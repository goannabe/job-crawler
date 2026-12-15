import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { getSessionCookie } from "better-auth/cookies";
import { getDb } from "../db";
import { env } from "../env";
import { parseAdminEmails, resolveRole } from "../services/roles";
import type { UserRole } from "../types";
import { hasCredentialAccount, isEmailSignIn, releaseSquattedEmail } from "./squatted-email";

const DEV_SECRET = "dev-only-secret-change-me-before-deploying-0123456789";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: UserRole;
}

export function isGoogleConfigured(): boolean {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const MIN_SECRET_LENGTH = 32;

function isLocalUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

export function authSecret(): string {
  const e = env();
  if (e.BETTER_AUTH_SECRET) {
    if (e.BETTER_AUTH_SECRET.length < MIN_SECRET_LENGTH)
      throw new Error(
        `BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters (openssl rand -base64 32)`,
      );
    return e.BETTER_AUTH_SECRET;
  }
  const mode = process.env.NODE_ENV;
  if ((mode === "development" || mode === "test") && isLocalUrl(e.BETTER_AUTH_URL))
    return DEV_SECRET;
  throw new Error("BETTER_AUTH_SECRET is required (openssl rand -base64 32)");
}

export function createAuth() {
  const e = env();
  const adminEmails = parseAdminEmails(e.ADMIN_EMAILS);
  return betterAuth({
    appName: "Personal Job Tracker",
    baseURL: e.BETTER_AUTH_URL,
    secret: authSecret(),
    onAPIError: { errorURL: new URL("/sign-in", e.BETTER_AUTH_URL).toString() },
    database: prismaAdapter(getDb(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    account: {
      accountLinking: { enabled: true, requireLocalEmailVerified: true },
    },
    socialProviders: isGoogleConfigured()
      ? {
          google: {
            clientId: e.GOOGLE_CLIENT_ID!,
            clientSecret: e.GOOGLE_CLIENT_SECRET!,
            prompt: "select_account",
            mapProfileToUser: async (profile) => {
              try {
                await releaseSquattedEmail(profile, env().ADMIN_EMAILS);
              } catch (err) {
                console.error(
                  "auth: could not release an unverified password account:",
                  err instanceof Error ? err.message : "error",
                );
              }
              return {};
            },
          },
        }
      : {},
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "user", input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({
            data: { ...user, role: resolveRole(user, adminEmails) },
          }),
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            if (isEmailSignIn(ctx) && !(await hasCredentialAccount(session.userId))) return false;
            const db = getDb();
            const user = await db.user.findUnique({ where: { id: session.userId } });
            if (user) {
              const role = resolveRole(user, parseAdminEmails(env().ADMIN_EMAILS));
              if (role !== user.role)
                await db.user.update({ where: { id: user.id }, data: { role } });
            }
            return { data: session };
          },
          after: async (session, ctx) => {
            if (!session || !isEmailSignIn(ctx)) return;
            if (await hasCredentialAccount(session.userId)) return;
            await getDb().session.deleteMany({ where: { id: session.id } });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

const moduleInstance = Symbol("ujc-auth-module");

const g = globalThis as unknown as { __ujcAuth?: Auth; __ujcAuthOwner?: symbol };

export function getAuth(): Auth {
  const stale = process.env.NODE_ENV === "development" && g.__ujcAuthOwner !== moduleInstance;
  if (!g.__ujcAuth || stale) {
    g.__ujcAuth = createAuth();
    g.__ujcAuthOwner = moduleInstance;
  }
  return g.__ujcAuth;
}

export function resetAuth(): void {
  g.__ujcAuth = undefined;
  g.__ujcAuthOwner = undefined;
}

export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  try {
    const session = await getAuth().api.getSession({ headers });
    if (!session) return null;
    const { user } = session;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      role: resolveRole(user, env().ADMIN_EMAILS),
    };
  } catch (err) {
    console.error(
      "auth: could not read the session:",
      err instanceof Error ? err.message : "error",
    );
    return null;
  }
}

export async function getOptionalSessionUser(headers: Headers): Promise<SessionUser | null> {
  if (!getSessionCookie(headers)) return null;
  return getSessionUser(headers);
}

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import {
  getAuth,
  getOptionalSessionUser,
  getSessionUser,
  isGoogleConfigured,
  resetAuth,
} from "../auth";
import { resetEnvCache } from "../env";
import { createUser, db, disconnect, resetDb, sessionHeadersFor } from "./helpers";

const saved = { ...process.env };
const SOURCE = { method: "social", provider: "google" } as never;

function setEnv(over: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCache();
  resetAuth();
}

beforeAll(() => setEnv({ ADMIN_EMAILS: "Admin@Example.com, other@example.com" }));
beforeEach(resetDb);
afterAll(async () => {
  process.env = saved;
  resetEnvCache();
  resetAuth();
  await disconnect();
});

describe("getOptionalSessionUser against real Postgres", () => {
  it("is null without a session cookie, with an unrelated cookie, and with a forged one", async () => {
    expect(await getOptionalSessionUser(new Headers())).toBeNull();
    expect(await getOptionalSessionUser(new Headers({ cookie: "theme=dark" }))).toBeNull();
    const u = await createUser("someone@example.com");
    const cookie = (await sessionHeadersFor(u.id)).get("cookie")!;
    const forged = new Headers({ cookie: cookie.slice(0, -6) + "AAAAAA" });
    expect(await getOptionalSessionUser(forged)).toBeNull();
  });

  it("returns the user and role for a valid session", async () => {
    const admin = await createUser("admin@example.com");
    const normal = await createUser("someone@example.com");
    expect((await getOptionalSessionUser(await sessionHeadersFor(admin.id)))?.role).toBe("admin");
    expect((await getOptionalSessionUser(await sessionHeadersFor(normal.id)))?.role).toBe("user");
  });
});

describe("getSessionUser against real Postgres", () => {
  it("returns null without a cookie, with a junk cookie, and for an expired session", async () => {
    expect(await getSessionUser(new Headers())).toBeNull();
    expect(
      await getSessionUser(new Headers({ cookie: "better-auth.session_token=junk.value" })),
    ).toBeNull();
    const u = await createUser("someone@example.com");
    const headers = await sessionHeadersFor(u.id);
    await db().session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getSessionUser(headers)).toBeNull();
  });

  it("rejects a cookie whose signature was tampered with", async () => {
    const u = await createUser("someone@example.com");
    const good = await sessionHeadersFor(u.id);
    const cookie = good.get("cookie")!;
    expect(await getSessionUser(good)).not.toBeNull();
    const forged = new Headers({ cookie: cookie.slice(0, -6) + "AAAAAA" });
    expect(await getSessionUser(forged)).toBeNull();
  });

  it("makes a normal Google user a user", async () => {
    const u = await createUser("someone@example.com", { name: "Some One" });
    const me = await getSessionUser(await sessionHeadersFor(u.id));
    expect(me).toEqual({
      id: u.id,
      name: "Some One",
      email: "someone@example.com",
      image: null,
      role: "user",
    });
  });

  it("makes a verified ADMIN_EMAILS user an admin regardless of case and spaces", async () => {
    const u = await createUser("ADMIN@example.com");
    expect((await getSessionUser(await sessionHeadersFor(u.id)))?.role).toBe("admin");
    const o = await createUser("Other@Example.com");
    expect((await getSessionUser(await sessionHeadersFor(o.id)))?.role).toBe("admin");
  });

  it("does not make an unverified listed email an admin", async () => {
    const u = await createUser("admin@example.com", { emailVerified: false });
    expect((await getSessionUser(await sessionHeadersFor(u.id)))?.role).toBe("user");
  });

  it("revokes admin on the next request when the email leaves ADMIN_EMAILS", async () => {
    const u = await createUser("admin@example.com");
    const headers = await sessionHeadersFor(u.id);
    expect((await getSessionUser(headers))?.role).toBe("admin");
    setEnv({ ADMIN_EMAILS: "someone-else@example.com" });
    expect((await getSessionUser(headers))?.role).toBe("user");
    setEnv({ ADMIN_EMAILS: "Admin@Example.com, other@example.com" });
  });

  it("ignores a stored admin role that the env no longer backs", async () => {
    const u = await createUser("nobody@example.com");
    await db().user.update({ where: { id: u.id }, data: { role: "admin" } });
    expect((await getSessionUser(await sessionHeadersFor(u.id)))?.role).toBe("user");
  });
});

describe("role sync on sign-in", () => {
  it("assigns the role when Better Auth creates the user", async () => {
    const ctx = await getAuth().$context;
    const admin = await ctx.internalAdapter.createUser(
      {
        name: "Ada",
        email: "admin@example.com",
        emailVerified: true,
      },
      SOURCE,
    );
    const normal = await ctx.internalAdapter.createUser(
      {
        name: "Bob",
        email: "bob@example.com",
        emailVerified: true,
      },
      SOURCE,
    );
    expect((await db().user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe("admin");
    expect((await db().user.findUniqueOrThrow({ where: { id: normal.id } })).role).toBe("user");
  });

  it("re-evaluates the stored role each time a session is created", async () => {
    const ctx = await getAuth().$context;
    const user = await ctx.internalAdapter.createUser(
      {
        name: "Ada",
        email: "admin@example.com",
        emailVerified: true,
      },
      SOURCE,
    );
    expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("admin");
    setEnv({ ADMIN_EMAILS: "" });
    const ctx2 = await getAuth().$context;
    await ctx2.internalAdapter.createSession(user.id, false);
    expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("user");
    setEnv({ ADMIN_EMAILS: "Admin@Example.com, other@example.com" });
    const ctx3 = await getAuth().$context;
    await ctx3.internalAdapter.createSession(user.id, false);
    expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("admin");
  });
});

describe("running without Google credentials", () => {
  it("builds the auth instance and reports Google as not configured", () => {
    setEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
    expect(isGoogleConfigured()).toBe(false);
    expect(() => getAuth()).not.toThrow();
  });

  it("reports Google as configured only when both values are set", () => {
    setEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: undefined });
    expect(isGoogleConfigured()).toBe(false);
    setEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    expect(isGoogleConfigured()).toBe(true);
    setEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
  });

  it("answers the Google sign-in endpoint with an error rather than crashing when not configured", async () => {
    setEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
    const res = await getAuth().handler(
      new Request("http://localhost:3000/api/auth/sign-in/social", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ provider: "google", callbackURL: "/" }),
      }),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

describe("auth secret", () => {
  const setMode = (mode: string) => {
    (process.env as Record<string, string>).NODE_ENV = mode;
  };
  const original = process.env.NODE_ENV;
  afterAll(() => setMode(original!));

  it("uses the placeholder only in development or test on a localhost URL", async () => {
    const { authSecret } = await import("../auth");
    setEnv({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_URL: "http://localhost:3000" });
    setMode("development");
    expect(authSecret()).toContain("dev-only");
    setMode("test");
    expect(authSecret()).toContain("dev-only");
    setEnv({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_URL: "http://127.0.0.1:3000" });
    expect(authSecret()).toContain("dev-only");
  });

  it("requires a secret in production, in other modes, and on a non-local URL", async () => {
    const { authSecret } = await import("../auth");
    setEnv({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_URL: "http://localhost:3000" });
    setMode("production");
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET is required/);
    setMode("staging");
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET is required/);
    setMode("development");
    setEnv({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_URL: "https://jobs.example.com" });
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET is required/);
    setEnv({ BETTER_AUTH_URL: "http://localhost.evil.com" });
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET is required/);
    setEnv({ BETTER_AUTH_URL: "not a url" });
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET is required/);
  });

  it("rejects a configured secret shorter than 32 characters and accepts a long one", async () => {
    const { authSecret } = await import("../auth");
    setMode("test");
    setEnv({ BETTER_AUTH_SECRET: "short-secret", BETTER_AUTH_URL: "http://localhost:3000" });
    expect(() => authSecret()).toThrow(/at least 32 characters/);
    const long = "x".repeat(32);
    setEnv({ BETTER_AUTH_SECRET: long });
    expect(authSecret()).toBe(long);
    setEnv({ BETTER_AUTH_SECRET: undefined, BETTER_AUTH_URL: "http://localhost:3000" });
  });
});

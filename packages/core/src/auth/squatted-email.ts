import { getDb } from "../db";
import { parseAdminEmails, resolveRole } from "../services/roles";

export interface GoogleProfileClaims {
  email?: string | null;
  email_verified?: boolean | string | null;
  name?: string | null;
  picture?: string | null;
}

export function isVerifiedClaim(value: unknown): boolean {
  return value === true || value === "true";
}

export async function releaseSquattedEmail(
  profile: GoogleProfileClaims,
  adminEmails: string | undefined,
): Promise<boolean> {
  if (!profile.email || !isVerifiedClaim(profile.email_verified)) return false;
  const email = profile.email.trim().toLowerCase();
  const released = await getDb().$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM users WHERE email = ${email} FOR UPDATE`;
    if (locked.length === 0) return null;
    const user = await tx.user.findUnique({ where: { email }, include: { accounts: true } });
    if (!user || user.emailVerified) return null;
    if (user.accounts.some((a) => a.providerId !== "credential")) return null;
    await tx.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        role: resolveRole({ email, emailVerified: true }, parseAdminEmails(adminEmails)),
        ...(profile.name ? { name: profile.name } : {}),
        ...(profile.picture ? { image: profile.picture } : {}),
      },
    });
    return user.id;
  });
  if (released === null) return false;
  await getDb().session.deleteMany({ where: { userId: released } });
  return true;
}

export async function hasCredentialAccount(userId: string): Promise<boolean> {
  const count = await getDb().account.count({ where: { userId, providerId: "credential" } });
  return count > 0;
}

export const EMAIL_SIGN_IN_PATH = "/sign-in/email";

export function isEmailSignIn(ctx: { path?: string } | null | undefined): boolean {
  return ctx?.path === EMAIL_SIGN_IN_PATH;
}

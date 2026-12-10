import type { UserRole } from "../types";

export function parseAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function resolveRole(
  user: { email?: string | null; emailVerified?: boolean | null },
  adminEmails: string | Set<string> | undefined,
): UserRole {
  if (!user.email || user.emailVerified !== true) return "user";
  const set = typeof adminEmails === "string" ? parseAdminEmails(adminEmails) : adminEmails;
  return set?.has(user.email.trim().toLowerCase()) ? "admin" : "user";
}

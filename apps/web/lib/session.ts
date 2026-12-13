import { cache } from "react";
import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { getOptionalSessionUser, type SessionUser } from "@ujc/core/auth";
import { signInUrl } from "./route-access";

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  return getOptionalSessionUser(await headers());
});

export async function requireUserPage(returnTo: string): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(signInUrl(returnTo));
  return user;
}

export async function requireAdminPage(returnTo: string): Promise<SessionUser> {
  const user = await requireUserPage(returnTo);
  if (user.role !== "admin") forbidden();
  return user;
}

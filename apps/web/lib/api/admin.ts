import { getOptionalSessionUser, getSessionUser, type SessionUser } from "@ujc/core/auth";
import { ApiError } from "./http";

export async function requireUser(req: Request): Promise<SessionUser> {
  const user = await getSessionUser(req.headers);
  if (!user) throw new ApiError(401, "unauthorized", "Sign in required");
  return user;
}

export async function requireAdmin(req: Request): Promise<SessionUser> {
  const user = await requireUser(req);
  if (user.role !== "admin")
    throw new ApiError(403, "forbidden", "This action needs the admin role");
  return user;
}

export async function optionalUser(req: Request): Promise<SessionUser | null> {
  return getOptionalSessionUser(req.headers);
}

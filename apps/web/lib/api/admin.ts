import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@ujc/core/env";
import { ApiError } from "./http";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function tokensMatch(provided: string, expected: string): boolean {
  return timingSafeEqual(digest(provided), digest(expected));
}

export function requireAdmin(req: Request) {
  checkAdminToken(req, env().ADMIN_API_TOKEN);
}

export function checkAdminToken(req: Request, expected: string | undefined) {
  if (!expected)
    throw new ApiError(
      403,
      "admin_disabled",
      "Admin API is disabled: ADMIN_API_TOKEN is not configured on the server",
    );
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || !tokensMatch(match[1]!.trim(), expected))
    throw new ApiError(401, "unauthorized", "Missing or invalid admin token", undefined, {
      "WWW-Authenticate": 'Bearer realm="admin"',
    });
}

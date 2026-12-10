import { env } from "@ujc/core/env";
import { ApiError } from "./http";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function allowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const own = originOf(req.url);
  if (own) allowed.add(own);
  const configured = originOf(env().BETTER_AUTH_URL);
  if (configured) allowed.add(configured);
  return allowed;
}

export function checkSameOrigin(req: Request): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") reject();
  const origin = req.headers.get("origin");
  if (origin !== null) {
    const parsed = origin === "null" ? null : originOf(origin);
    if (!parsed || !allowedOrigins(req).has(parsed)) reject();
  }
}

function reject(): never {
  throw new ApiError(
    403,
    "cross_site_request",
    "Cross-site requests are not allowed for this endpoint",
  );
}

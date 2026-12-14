import type { UserRole } from "@ujc/core/types";

export type Access =
  | { kind: "allow" }
  | { kind: "redirect"; to: string }
  | { kind: "forbidden-page" }
  | { kind: "json"; status: 401 | 403; code: string; message: string };

const ADMIN_PAGES = ["/sources", "/runs"];
const USER_PAGES = ["/account", "/tracker"];
const ADMIN_API = ["/api/v1/crawl", "/api/v1/sources"];
const USER_API = ["/api/v1/me", "/api/v1/billing"];

const under = (pathname: string, prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function requiredRole(pathname: string): "admin" | "user" | null {
  if (under(pathname, ADMIN_PAGES) || under(pathname, ADMIN_API)) return "admin";
  if (under(pathname, USER_PAGES) || under(pathname, USER_API)) return "user";
  return null;
}

export function signInUrl(pathname: string, search = ""): string {
  return `/sign-in?returnTo=${encodeURIComponent(safeReturnTo(pathname + search))}`;
}

export function decideAccess(pathname: string, search: string, role: UserRole | null): Access {
  const needed = requiredRole(pathname);
  if (!needed) return { kind: "allow" };
  const isApi = pathname.startsWith("/api/");
  if (!role)
    return isApi
      ? { kind: "json", status: 401, code: "unauthorized", message: "Sign in required" }
      : { kind: "redirect", to: signInUrl(pathname, search) };
  if (needed === "admin" && role !== "admin")
    return isApi
      ? {
          kind: "json",
          status: 403,
          code: "forbidden",
          message: "This action needs the admin role",
        }
      : { kind: "forbidden-page" };
  return { kind: "allow" };
}

const INTERNAL = "http://internal.invalid";

function hasUnsafeChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f || ch === "\\") return true;
  }
  return false;
}

export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || hasUnsafeChar(value)) return "/";
  let url: URL;
  try {
    url = new URL(value, INTERNAL);
  } catch {
    return "/";
  }
  if (url.origin !== INTERNAL) return "/";
  const out = url.pathname + url.search + url.hash;
  return out.startsWith("//") ? "/" : out;
}

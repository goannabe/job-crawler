import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@ujc/core/auth";
import { buildCsp, newNonce } from "@/lib/csp";
import { decideAccess, requiredRole } from "@/lib/route-access";

function withCsp(req: NextRequest, init?: { rewriteTo?: URL; status?: number }) {
  const nonce = newNonce();
  const https =
    req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const csp = buildCsp({ nonce, dev: process.env.NODE_ENV === "development", https });
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = init?.rewriteTo
    ? NextResponse.rewrite(init.rewriteTo, { request: { headers }, status: init.status })
    : NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const proceed = () => (isApi ? NextResponse.next() : withCsp(req));
  if (!requiredRole(pathname)) return proceed();

  const user = await getSessionUser(req.headers);
  const access = decideAccess(pathname, search, user?.role ?? null);

  switch (access.kind) {
    case "allow":
      return proceed();
    case "redirect":
      return NextResponse.redirect(new URL(access.to, req.url));
    case "forbidden-page":
      return withCsp(req, { rewriteTo: new URL("/403", req.url), status: 403 });
    case "json":
      return NextResponse.json(
        { error: { code: access.code, message: access.message } },
        { status: access.status },
      );
  }
}

export const config = {
  matcher: [
    "/sources/:path*",
    "/runs/:path*",
    "/account/:path*",
    "/tracker/:path*",
    "/api/v1/crawl/:path*",
    "/api/v1/sources/:path*",
    "/api/v1/me/:path*",
    "/api/v1/billing/:path*",
    "/((?!api/|_next/|.*\\..*).*)",
  ],
};

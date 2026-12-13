import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@ujc/core/auth";
import { decideAccess, requiredRole } from "@/lib/route-access";

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (!requiredRole(pathname)) return NextResponse.next();

  const user = await getSessionUser(req.headers);
  const access = decideAccess(pathname, search, user?.role ?? null);

  switch (access.kind) {
    case "allow":
      return NextResponse.next();
    case "redirect":
      return NextResponse.redirect(new URL(access.to, req.url));
    case "forbidden-page":
      return NextResponse.rewrite(new URL("/403", req.url), { status: 403 });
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
    "/api/v1/crawl/:path*",
    "/api/v1/sources/:path*",
    "/api/v1/me/:path*",
    "/api/v1/billing/:path*",
  ],
};

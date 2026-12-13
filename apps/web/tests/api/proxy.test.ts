import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { NextRequest } from "next/server";
import { ADMIN_USER, mockEnv, NORMAL_USER, state } from "./helpers";

let proxy: typeof import("../../proxy");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  proxy = await import("../../proxy");
});

beforeEach(() => {
  state.user = ADMIN_USER;
});

const call = (path: string) => proxy.proxy(new NextRequest(`http://localhost:3000${path}`));

describe("proxy.ts", () => {
  it("redirects a signed-out visitor from admin and account pages to sign-in", async () => {
    state.user = null;
    for (const path of ["/sources", "/runs", "/account/saved", "/account/billing"]) {
      const res = await call(path);
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        `http://localhost:3000/sign-in?returnTo=${encodeURIComponent(path)}`,
      );
    }
  });

  it("returns 401 JSON for signed-out API calls", async () => {
    state.user = null;
    for (const path of [
      "/api/v1/crawl/settings",
      "/api/v1/sources",
      "/api/v1/sources/apify",
      "/api/v1/me",
      "/api/v1/me/saved-jobs",
      "/api/v1/me/billing",
      "/api/v1/billing/checkout",
      "/api/v1/billing/portal",
    ]) {
      const res = await call(path);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("unauthorized");
    }
  });

  it("serves a 403 page to a non-admin on admin pages and 403 JSON on admin APIs", async () => {
    state.user = NORMAL_USER;
    const page = await call("/sources");
    expect(page.status).toBe(403);
    expect(page.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/403");
    const api = await call("/api/v1/crawl/run");
    expect(api.status).toBe(403);
    expect((await api.json()).error.code).toBe("forbidden");
    const sources = await call("/api/v1/sources/apify");
    expect(sources.status).toBe(403);
  });

  it("passes admins through admin routes and users through their own", async () => {
    expect((await call("/runs")).headers.get("x-middleware-next")).toBe("1");
    state.user = NORMAL_USER;
    expect((await call("/account/saved")).headers.get("x-middleware-next")).toBe("1");
    expect((await call("/api/v1/me")).headers.get("x-middleware-next")).toBe("1");
  });

  it("does not touch public routes, even when signed out", async () => {
    state.user = null;
    for (const path of ["/", "/jobs/3", "/sign-in", "/api/v1/jobs", "/api/v1/webhooks/stripe"]) {
      expect((await call(path)).headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("runs on every protected route and no others", () => {
    expect(proxy.config.matcher).toEqual(
      expect.arrayContaining([
        "/sources/:path*",
        "/runs/:path*",
        "/account/:path*",
        "/api/v1/crawl/:path*",
        "/api/v1/sources/:path*",
        "/api/v1/me/:path*",
        "/api/v1/billing/:path*",
      ]),
    );
    expect(proxy.config.matcher.some((m: string) => m.includes("webhooks"))).toBe(false);
  });
});

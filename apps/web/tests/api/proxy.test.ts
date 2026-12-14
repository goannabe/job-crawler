import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { NextRequest } from "next/server";
import { ADMIN_USER, getSessionUserSpy, mockEnv, NORMAL_USER, state } from "./helpers";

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
    for (const path of ["/sources", "/runs", "/account/saved", "/account/billing", "/tracker"]) {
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
    expect((await call("/tracker")).headers.get("x-middleware-next")).toBe("1");
    expect((await call("/api/v1/me")).headers.get("x-middleware-next")).toBe("1");
  });

  it("never looks up the session for public pages", async () => {
    getSessionUserSpy.mockClear();
    for (const path of ["/", "/privacy", "/jobs/3"]) await call(path);
    expect(getSessionUserSpy).not.toHaveBeenCalled();
    await call("/runs");
    expect(getSessionUserSpy).toHaveBeenCalledTimes(1);
  });

  it("only asks browsers to upgrade requests when the request is HTTPS", async () => {
    const plain = await call("/");
    expect(plain.headers.get("content-security-policy")).not.toContain("upgrade-insecure-requests");
    const forwarded = await proxy.proxy(
      new NextRequest("http://localhost:3000/", { headers: { "x-forwarded-proto": "https" } }),
    );
    expect(forwarded.headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
    const secure = await proxy.proxy(new NextRequest("https://jobs.example.dev/"));
    expect(secure.headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
  });

  it("does not touch public routes, even when signed out", async () => {
    state.user = null;
    for (const path of ["/", "/jobs/3", "/sign-in", "/api/v1/jobs", "/api/v1/webhooks/stripe"]) {
      expect((await call(path)).headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("adds a nonce-based CSP to pages, with the same nonce in the request headers", async () => {
    for (const path of ["/", "/privacy", "/jobs/3", "/runs"]) {
      const res = await call(path);
      const csp = res.headers.get("content-security-policy")!;
      const nonce = /'nonce-([^']+)'/.exec(csp)![1]!;
      expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
      expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
      expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    }
    const a = (await call("/")).headers.get("content-security-policy");
    const b = (await call("/")).headers.get("content-security-policy");
    expect(a).not.toBe(b);
  });

  it("keeps the CSP on the 403 page rewrite and leaves API responses without a page CSP", async () => {
    state.user = NORMAL_USER;
    const page = await call("/sources");
    expect(page.status).toBe(403);
    expect(page.headers.get("content-security-policy")).toContain("'nonce-");
    expect(page.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
    const api = await call("/api/v1/me");
    expect(api.headers.get("content-security-policy")).toBeNull();
    expect(api.headers.get("x-middleware-request-x-nonce")).toBeNull();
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

  it("has one page matcher that skips the API, Next internals and files with an extension", () => {
    const pattern = proxy.config.matcher.find((m: string) => m.startsWith("/(("))!;
    const re = new RegExp(`^${pattern}$`);
    for (const path of ["/", "/privacy", "/jobs/3", "/sign-in", "/opengraph-image", "/nope"])
      expect(re.test(path)).toBe(true);
    for (const path of [
      "/api/v1/jobs",
      "/api/docs",
      "/_next/static/chunks/a.js",
      "/icon.svg",
      "/robots.txt",
      "/sitemap.xml",
    ])
      expect(re.test(path)).toBe(false);
  });
});

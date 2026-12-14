import { describe, expect, it } from "@jest/globals";
import { decideAccess, requiredRole, safeReturnTo, signInUrl } from "@/lib/route-access";

describe("requiredRole", () => {
  it.each([
    ["/sources", "admin"],
    ["/runs", "admin"],
    ["/runs/5", "admin"],
    ["/api/v1/crawl/settings", "admin"],
    ["/api/v1/crawl/run", "admin"],
    ["/api/v1/sources", "admin"],
    ["/api/v1/sources/reed-software", "admin"],
    ["/account/saved", "user"],
    ["/tracker", "user"],
    ["/tracker/anything", "user"],
    ["/account/billing", "user"],
    ["/api/v1/me", "user"],
    ["/api/v1/me/billing", "user"],
    ["/api/v1/billing/checkout", "user"],
    ["/api/v1/billing/portal", "user"],
    ["/api/v1/me/saved-jobs/3", "user"],
    ["/api/v1/me/saved-jobs/manual", "user"],
    ["/api/v1/me/saved-jobs/import-preview", "user"],
  ])("%s needs %s", (path, role) => {
    expect(requiredRole(path)).toBe(role);
  });

  it.each([
    "/",
    "/jobs/4",
    "/software-engineering",
    "/sign-in",
    "/api/v1/jobs",
    "/api/v1/stats",
    "/api/auth/get-session",
    "/sourcesx",
    "/api/v1/menu",
    "/api/v1/webhooks/stripe",
    "/api/v1/billingx",
  ])("%s is public", (path) => {
    expect(requiredRole(path)).toBeNull();
  });
});

describe("decideAccess", () => {
  it("redirects a signed-out visitor to sign-in with the return URL", () => {
    expect(decideAccess("/sources", "?a=1", null)).toEqual({
      kind: "redirect",
      to: "/sign-in?returnTo=%2Fsources%3Fa%3D1",
    });
    expect(decideAccess("/tracker", "?view=list", null)).toEqual({
      kind: "redirect",
      to: signInUrl("/tracker", "?view=list"),
    });
    expect(decideAccess("/account/saved", "", null)).toEqual({
      kind: "redirect",
      to: signInUrl("/account/saved"),
    });
  });

  it("answers signed-out API calls with 401 JSON, not a redirect", () => {
    expect(decideAccess("/api/v1/crawl/run", "", null)).toMatchObject({
      kind: "json",
      status: 401,
    });
    expect(decideAccess("/api/v1/me", "", null)).toMatchObject({ kind: "json", status: 401 });
  });

  it("blocks a non-admin from admin pages and APIs", () => {
    expect(decideAccess("/runs", "", "user")).toEqual({ kind: "forbidden-page" });
    expect(decideAccess("/api/v1/crawl/settings", "", "user")).toMatchObject({
      kind: "json",
      status: 403,
    });
  });

  it("lets admins into admin routes and any user into account routes", () => {
    expect(decideAccess("/sources", "", "admin")).toEqual({ kind: "allow" });
    expect(decideAccess("/api/v1/crawl/runs", "", "admin")).toEqual({ kind: "allow" });
    expect(decideAccess("/account/saved", "", "user")).toEqual({ kind: "allow" });
    expect(decideAccess("/tracker", "?view=list", "user")).toEqual({ kind: "allow" });
    expect(decideAccess("/api/v1/me/saved-jobs", "", "user")).toEqual({ kind: "allow" });
  });

  it("leaves public routes alone", () => {
    expect(decideAccess("/", "", null)).toEqual({ kind: "allow" });
    expect(decideAccess("/api/v1/jobs", "?q=x", null)).toEqual({ kind: "allow" });
  });
});

describe("safeReturnTo", () => {
  it.each([
    ["/sources", "/sources"],
    ["/?job=4&page=2", "/?job=4&page=2"],
    ["/account/saved?status=applied#top", "/account/saved?status=applied#top"],
    ["/jobs/12#apply", "/jobs/12#apply"],
    ["/a%2Fb?x=%20y", "/a%2Fb?x=%20y"],
    [undefined, "/"],
    [null, "/"],
    ["", "/"],
    ["relative/path", "/"],
    ["https://evil.example", "/"],
    ["http://evil.example/x", "/"],
    ["//evil.example", "/"],
    ["///evil.example", "/"],
    ["/\\evil.example", "/"],
    ["/\\/evil.example", "/"],
    ["/\t/evil.example", "/"],
    ["/\n/evil.example", "/"],
    ["/\r/evil.example", "/"],
    ["/\u0000/evil.example", "/"],
    ["/\u007F/evil.example", "/"],
    ["/ok\n", "/"],
    ["javascript:alert(1)", "/"],
    ["data:text/html,hi", "/"],
    ["/.//evil.example", "/"],
    ["/..//evil.example", "/"],
    ["/x/..//evil.example", "/"],
    ["/%2e//evil.example", "/"],
    ["/%2E%2E//evil.example", "/"],
    ["/jobs/../sources", "/sources"],
  ])("%j -> %s", (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });

  it("never lets a tab, newline or percent-encoded trick escape the origin", () => {
    for (const input of [
      "/%09/evil.example",
      "/%0a/evil.example",
      "/%5Cevil.example",
      "/%2F/evil.example",
    ]) {
      const out = safeReturnTo(input);
      expect(out.startsWith("/")).toBe(true);
      expect(out.startsWith("//")).toBe(false);
      expect(new URL(out, "http://app.test").origin).toBe("http://app.test");
    }
  });

  it("sign-in URLs built for the proxy are sanitised too", () => {
    expect(signInUrl("/sources", "?a=1#x")).toBe("/sign-in?returnTo=%2Fsources%3Fa%3D1%23x");
    expect(signInUrl("//evil.example")).toBe("/sign-in?returnTo=%2F");
  });
});

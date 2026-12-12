import { describe, expect, it } from "@jest/globals";
import { DEFAULT_SMOKE_BASE_URL, HTTP_CHECKS, resolveBaseUrl, runHttpChecks } from "./smoke";

const reply = (status: number, type: string, body: unknown = {}) => ({
  status,
  headers: { get: (n: string) => (n === "content-type" ? type : null) },
  json: async () => body,
});

describe("resolveBaseUrl", () => {
  it("defaults to the local dev server", () => {
    expect(resolveBaseUrl({})).toBe(DEFAULT_SMOKE_BASE_URL);
    expect(resolveBaseUrl({ SMOKE_BASE_URL: "  " })).toBe("http://localhost:3000");
  });

  it("takes any http or https URL and drops the path", () => {
    expect(resolveBaseUrl({ SMOKE_BASE_URL: "https://jobs.example.dev/some/path/" })).toBe(
      "https://jobs.example.dev",
    );
  });

  it("rejects other schemes and garbage", () => {
    expect(() => resolveBaseUrl({ SMOKE_BASE_URL: "file:///etc/passwd" })).toThrow("http");
    expect(() => resolveBaseUrl({ SMOKE_BASE_URL: "not a url" })).toThrow();
  });
});

describe("runHttpChecks", () => {
  const good = async (url: string) => {
    if (url.endsWith("/api/health")) return reply(200, "application/json", { status: "ok" });
    if (url.endsWith("/")) return reply(200, "text/html; charset=utf-8");
    if (url.includes("/api/v1/jobs")) return reply(200, "application/json", { data: [] });
    if (url.endsWith("openapi.json")) return reply(200, "application/json", { openapi: "3.1.0" });
    return reply(401, "application/json", { error: {} });
  };

  it("passes against a healthy site and hits the base URL given", async () => {
    const urls: string[] = [];
    const results = await runHttpChecks("https://x.example", async (u) => {
      urls.push(u);
      return good(u);
    });
    expect(results.every((r) => r.ok)).toBe(true);
    expect(urls.every((u) => u.startsWith("https://x.example/"))).toBe(true);
    expect(results).toHaveLength(HTTP_CHECKS.length);
  });

  it("reports a wrong status, a wrong body and a network failure", async () => {
    const results = await runHttpChecks("http://x", async (u) => {
      if (u.endsWith("/api/health")) return reply(503, "application/json");
      if (u.includes("/api/v1/jobs")) return reply(200, "application/json", { nope: 1 });
      if (u.endsWith("openapi.json")) throw new Error("connect ECONNREFUSED");
      return good(u);
    });
    const byName = Object.fromEntries(results.map((r) => [r.name, r]));
    expect(byName.health).toMatchObject({ ok: false, detail: "expected HTTP 200, got 503" });
    expect(byName["public jobs list"]).toMatchObject({ ok: false, detail: "no data array" });
    expect(byName["openapi document"]).toMatchObject({ ok: false });
    expect(byName["openapi document"]!.detail).toContain("ECONNREFUSED");
    expect(byName["home page"]!.ok).toBe(true);
  });

  it("fails when the admin API answers anonymous callers", async () => {
    const results = await runHttpChecks("http://x", async (u) =>
      u.includes("/crawl/settings") ? reply(200, "application/json") : good(u),
    );
    expect(results.find((r) => r.name.startsWith("admin API"))!.ok).toBe(false);
  });
});

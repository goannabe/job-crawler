import { describe, expect, it } from "@jest/globals";
import {
  DEFAULT_SMOKE_BASE_URL,
  HTTP_CHECKS,
  backoffDelay,
  buildChecks,
  healthCheck,
  resolveAttempts,
  resolveBaseUrl,
  runHttpChecks,
  runHttpChecksWithRetry,
} from "./smoke";

const reply = (status: number, type: string, body: unknown = {}) => ({
  status,
  headers: { get: (n: string) => (n === "content-type" ? type : null) },
  json: async () => body,
  text: async () => (typeof body === "string" ? body : ""),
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
    if (url.endsWith("/robots.txt"))
      return reply(200, "text/plain", `Sitemap: ${new URL(url).origin}/sitemap.xml`);
    if (url.endsWith("/") || url.endsWith("/software-engineering"))
      return reply(200, "text/html; charset=utf-8");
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

  it("fails when robots.txt points at another host or has no sitemap", async () => {
    const run = (body: string) =>
      runHttpChecks("https://jobs.example.dev", async (u) =>
        u.endsWith("/robots.txt") ? reply(200, "text/plain", body) : good(u),
      );
    const find = (rs: Awaited<ReturnType<typeof run>>) =>
      rs.find((r) => r.name.startsWith("robots.txt"))!;
    expect(find(await run("Sitemap: https://jobs.example.dev/sitemap.xml")).ok).toBe(true);
    expect(find(await run("Sitemap: http://localhost:3000/sitemap.xml"))).toMatchObject({
      ok: false,
      detail: expect.stringContaining("localhost:3000"),
    });
    expect(find(await run("User-Agent: *")).detail).toBe("no Sitemap line");
  });

  it("fails when the admin API answers anonymous callers", async () => {
    const results = await runHttpChecks("http://x", async (u) =>
      u.includes("/crawl/settings") ? reply(200, "application/json") : good(u),
    );
    expect(results.find((r) => r.name.startsWith("admin API"))!.ok).toBe(false);
  });
});

describe("runHttpChecksWithRetry", () => {
  const healthy = (url: string) => {
    if (url.endsWith("/api/health")) return reply(200, "application/json", { status: "ok" });
    if (url.endsWith("/robots.txt"))
      return reply(200, "text/plain", `Sitemap: ${new URL(url).origin}/sitemap.xml`);
    if (url.endsWith("/") || url.endsWith("/software-engineering")) return reply(200, "text/html");
    if (url.includes("/api/v1/jobs")) return reply(200, "application/json", { data: [] });
    if (url.endsWith("openapi.json")) return reply(200, "application/json", { openapi: "3.1.0" });
    return reply(401, "application/json", { error: {} });
  };

  it("covers the pages the deploy must keep alive", () => {
    const paths = HTTP_CHECKS.map((c) => c.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        "/api/health",
        "/",
        "/software-engineering",
        "/api/v1/jobs?pageSize=1",
      ]),
    );
  });

  it("retries only the failing checks and succeeds once the site recovers", async () => {
    let healthCalls = 0;
    const calls: string[] = [];
    const sleeps: number[] = [];
    const results = await runHttpChecksWithRetry("http://x", {
      attempts: 5,
      baseDelayMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async (u) => {
        calls.push(u);
        if (u.endsWith("/api/health") && ++healthCalls < 3) return reply(503, "application/json");
        return healthy(u);
      },
    });
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results).toHaveLength(HTTP_CHECKS.length);
    expect(sleeps).toEqual([100, 200]);
    expect(calls.filter((u) => u.endsWith("/api/health"))).toHaveLength(3);
    expect(calls.filter((u) => u.endsWith("/software-engineering"))).toHaveLength(1);
  });

  it("gives up after the last attempt and reports the failure", async () => {
    const sleeps: number[] = [];
    const results = await runHttpChecksWithRetry("http://x", {
      attempts: 3,
      baseDelayMs: 10,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async (u) =>
        u.endsWith("/api/health") ? reply(503, "application/json") : healthy(u),
    });
    expect(results.find((r) => r.name === "health")).toMatchObject({
      ok: false,
      detail: "expected HTTP 200, got 503",
    });
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
    expect(sleeps).toEqual([10, 20]);
  });

  it("runs once without sleeping when attempts is 1", async () => {
    const sleep = async () => {
      throw new Error("should not sleep");
    };
    const results = await runHttpChecksWithRetry("http://x", {
      attempts: 1,
      sleep,
      fetchImpl: async () => reply(500, "text/plain"),
    });
    expect(results.every((r) => !r.ok)).toBe(true);
  });
});

describe("backoffDelay", () => {
  it("doubles and caps", () => {
    expect([1, 2, 3, 4, 5].map((a) => backoffDelay(a, 3000, 10_000))).toEqual([
      3000, 6000, 10_000, 10_000, 10_000,
    ]);
  });
});

describe("resolveAttempts", () => {
  it("defaults to one attempt and validates the range", () => {
    expect(resolveAttempts({})).toBe(1);
    expect(resolveAttempts({ SMOKE_ATTEMPTS: " 8 " })).toBe(8);
    expect(() => resolveAttempts({ SMOKE_ATTEMPTS: "0" })).toThrow("SMOKE_ATTEMPTS");
    expect(() => resolveAttempts({ SMOKE_ATTEMPTS: "abc" })).toThrow("SMOKE_ATTEMPTS");
    expect(() => resolveAttempts({ SMOKE_ATTEMPTS: "99" })).toThrow("SMOKE_ATTEMPTS");
  });
});

describe("build identity check", () => {
  const run = (expected: string | undefined, body: unknown) =>
    runHttpChecks("http://x", async () => reply(200, "application/json", body), [
      healthCheck(expected),
    ]);

  it("passes when the served build matches", async () => {
    expect((await run("abc", { status: "ok", build: "abc" }))[0]!.ok).toBe(true);
  });

  it("fails when another build is serving or none is reported", async () => {
    const other = (await run("abc", { status: "ok", build: "old" }))[0]!;
    expect(other.ok).toBe(false);
    expect(other.detail).toContain("expected abc");
    expect((await run("abc", { status: "ok" }))[0]!.detail).toContain("unknown");
  });

  it("ignores the build when none is expected", async () => {
    expect((await run(undefined, { status: "ok", build: "old" }))[0]!.ok).toBe(true);
    expect((await run("  ", { status: "ok" }))[0]!.ok).toBe(true);
  });

  it("buildChecks swaps in the expectation from SMOKE_EXPECT_BUILD", () => {
    const checks = buildChecks({ SMOKE_EXPECT_BUILD: "abc" });
    expect(checks).toHaveLength(HTTP_CHECKS.length);
    expect(checks[0]!.json!({ status: "ok", build: "zzz" })).toContain("expected abc");
  });
});

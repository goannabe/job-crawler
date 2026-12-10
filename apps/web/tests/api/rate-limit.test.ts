import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  checkRateLimit,
  clientIp,
  MemoryRateLimitStore,
  rateLimitHeaders,
  RATE_LIMITS,
} from "@/lib/api/rate-limit";
import { request } from "./helpers";

describe("MemoryRateLimitStore", () => {
  it("counts hits inside a window and resets after it", async () => {
    let now = 1_000_000;
    const store = new MemoryRateLimitStore(() => now);
    expect((await store.hit("k", 60_000)).count).toBe(1);
    expect((await store.hit("k", 60_000)).count).toBe(2);
    expect((await store.hit("other", 60_000)).count).toBe(1);
    now += 60_001;
    const reset = await store.hit("k", 60_000);
    expect(reset.count).toBe(1);
    expect(reset.resetAtMs).toBe(now + 60_000);
  });
});

describe("clientIp", () => {
  it("prefers the first x-forwarded-for entry, then x-real-ip, then unknown", () => {
    expect(clientIp(request("/", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } }))).toBe(
      "1.1.1.1",
    );
    const real = new Request("http://localhost/", { headers: { "x-real-ip": "3.3.3.3" } });
    expect(clientIp(real)).toBe("3.3.3.3");
    expect(clientIp(new Request("http://localhost/"))).toBe("unknown");
  });
});

describe("checkRateLimit", () => {
  it("allows up to the limit then blocks, with remaining and retry-after", async () => {
    const now = 5_000_000;
    const store = new MemoryRateLimitStore(() => now);
    const req = request("/");
    const { limit } = RATE_LIMITS.write;
    for (let i = 1; i <= limit; i++) {
      const r = (await checkRateLimit(req, "write", store, () => now))!;
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(limit - i);
    }
    const blocked = (await checkRateLimit(req, "write", store, () => now))!;
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(60);
    expect(rateLimitHeaders(blocked)).toEqual({
      "X-RateLimit-Limit": "10",
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": String(Math.ceil((now + 60_000) / 1000)),
    });
  });

  it("keeps read and write counters and different IPs separate", async () => {
    const store = new MemoryRateLimitStore();
    const a = request("/", { headers: { "x-forwarded-for": "10.0.0.1" } });
    const b = request("/", { headers: { "x-forwarded-for": "10.0.0.2" } });
    await checkRateLimit(a, "write", store);
    expect((await checkRateLimit(a, "read", store))!.remaining).toBe(RATE_LIMITS.read.limit - 1);
    expect((await checkRateLimit(b, "write", store))!.remaining).toBe(RATE_LIMITS.write.limit - 1);
  });

  describe("when the store fails", () => {
    beforeEach(() => {
      jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("fails open", async () => {
      const broken = {
        hit: async () => {
          throw new Error("redis down");
        },
      };
      expect(await checkRateLimit(request("/"), "read", broken)).toBeNull();
    });
  });
});

describe("RedisRateLimitStore", () => {
  it("runs the atomic script and converts the TTL to a reset time", async () => {
    const evalMock = jest.fn<(...args: unknown[]) => Promise<number[]>>(async () => [3, 42_000]);
    jest.resetModules();
    jest.doMock("@ujc/core/queue", () => ({
      QUEUES: { scheduler: "crawl-scheduler" },
      getQueue: () => ({ client: Promise.resolve({ eval: evalMock }) }),
    }));
    const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
    const before = Date.now();
    const hit = await new RedisRateLimitStore().hit("ujc:rl:read:1.1.1.1", 60_000);
    expect(hit.count).toBe(3);
    expect(hit.resetAtMs).toBeGreaterThanOrEqual(before + 42_000);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      "ujc:rl:read:1.1.1.1",
      "60000",
    );
    jest.dontMock("@ujc/core/queue");
  });
});

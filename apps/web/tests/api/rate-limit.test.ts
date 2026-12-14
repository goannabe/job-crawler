import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  checkRateLimit,
  clientIp,
  MemoryRateLimitStore,
  rateLimitHeaders,
  RATE_LIMITS,
  setFallbackStore,
} from "@/lib/api/rate-limit";
import { request } from "./helpers";

describe("MemoryRateLimitStore", () => {
  it("stays bounded under many distinct keys, dropping expired entries first", async () => {
    let now = 0;
    const store = new MemoryRateLimitStore(() => now, 100);
    for (let i = 0; i < 1000; i++) await store.hit(`k${i}`, 60_000);
    expect(store.size).toBeLessThanOrEqual(100);
    now = 61_000;
    await store.hit("fresh", 60_000);
    expect(store.size).toBe(1);
    expect((await store.hit("fresh", 60_000)).count).toBe(2);
  });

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

    const broken = {
      hit: async () => {
        throw new Error("redis down");
      },
      peek: async () => {
        throw new Error("redis down");
      },
    };

    it("falls back to a per-instance limiter that still counts and blocks", async () => {
      const fallback = new MemoryRateLimitStore();
      const { limit } = RATE_LIMITS.write;
      const req = request("/", { headers: { "x-forwarded-for": "10.9.9.9" } });
      for (let i = 1; i <= limit; i++) {
        const r = await checkRateLimit(req, "write", broken, Date.now, fallback);
        expect(r.allowed).toBe(true);
        expect(r.remaining).toBe(limit - i);
      }
      expect((await checkRateLimit(req, "write", broken, Date.now, fallback)).allowed).toBe(false);
    });

    it("applies to every limit kind", async () => {
      for (const kind of Object.keys(RATE_LIMITS) as (keyof typeof RATE_LIMITS)[]) {
        const r = await checkRateLimit(
          request("/"),
          kind,
          broken,
          Date.now,
          new MemoryRateLimitStore(),
        );
        expect(r.limit).toBe(RATE_LIMITS[kind].limit);
        expect(r.remaining).toBe(RATE_LIMITS[kind].limit - 1);
      }
    });

    it("logs once per outage, not on every request, and again after a recovery", async () => {
      setFallbackStore(undefined);
      const spy = console.error as jest.Mock;
      spy.mockClear();
      const fallback = new MemoryRateLimitStore();
      const healthy = new MemoryRateLimitStore();
      await checkRateLimit(request("/"), "read", broken, Date.now, fallback);
      await checkRateLimit(request("/"), "read", broken, Date.now, fallback);
      await checkRateLimit(request("/"), "read", broken, Date.now, fallback);
      expect(spy).toHaveBeenCalledTimes(1);
      await checkRateLimit(request("/"), "read", healthy, Date.now, fallback);
      await checkRateLimit(request("/"), "read", broken, Date.now, fallback);
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });
});

describe("RedisRateLimitStore", () => {
  it("runs the atomic script and converts the TTL to a reset time", async () => {
    const evalMock = jest.fn<(...args: unknown[]) => Promise<number[]>>(async () => [3, 42_000]);
    const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
    const before = Date.now();
    const hit = await new RedisRateLimitStore({ client: async () => ({ eval: evalMock }) }).hit(
      "ujc:rl:read:1.1.1.1",
      60_000,
    );
    expect(hit.count).toBe(3);
    expect(hit.resetAtMs).toBeGreaterThanOrEqual(before + 42_000);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("INCR"),
      1,
      "ujc:rl:read:1.1.1.1",
      "60000",
    );
  });

  it("uses a plain Redis client and never creates a BullMQ queue", async () => {
    const evalMock = jest.fn<(...args: unknown[]) => Promise<number[]>>(async () => [1, 1000]);
    const getQueue = jest.fn();
    jest.resetModules();
    jest.doMock("@ujc/core/queue", () => ({
      getQueue,
      strictRedisClient: async () => ({ eval: evalMock }),
    }));
    const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
    await new RedisRateLimitStore().hit("k", 1000);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(getQueue).not.toHaveBeenCalled();
    jest.dontMock("@ujc/core/queue");
  });

  describe("when Redis is unreachable", () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("fails the hit, and the request is still limited by the fallback", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
      const store = new RedisRateLimitStore({
        client: async () => {
          throw new Error("redis connection timed out");
        },
      });
      const r = await checkRateLimit(
        request("/"),
        "read",
        store,
        Date.now,
        new MemoryRateLimitStore(),
      );
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(RATE_LIMITS.read.limit - 1);
    });

    it("times out a hung Redis instead of hanging the request", async () => {
      const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
      const store = new RedisRateLimitStore({
        client: () => new Promise(() => {}),
        timeoutMs: 20,
      });
      await expect(store.hit("k", 1000)).rejects.toThrow("timed out");
    });

    it("stops calling Redis for a while after a failure, then tries again", async () => {
      const { RedisRateLimitStore } = await import("@/lib/api/rate-limit");
      let now = 1_000;
      let healthy = false;
      const client = jest.fn(async () => {
        if (!healthy) throw new Error("down");
        return { eval: async () => [1, 500] };
      });
      const store = new RedisRateLimitStore({ client, now: () => now, retryAfterMs: 30_000 });
      await expect(store.hit("k", 1000)).rejects.toThrow("down");
      await expect(store.hit("k", 1000)).rejects.toThrow("skipping Redis");
      await expect(store.hit("k", 1000)).rejects.toThrow("skipping Redis");
      expect(client).toHaveBeenCalledTimes(1);
      now += 30_001;
      healthy = true;
      expect((await store.hit("k", 1000)).count).toBe(1);
      expect(client).toHaveBeenCalledTimes(2);
    });
  });
});

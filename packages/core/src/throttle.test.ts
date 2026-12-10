import { describe, expect, it, jest } from "@jest/globals";
import {
  LocalThrottle,
  RESERVE_SLOT_SCRIPT,
  RedisThrottle,
  THROTTLE_KEY_PREFIX,
  type HostThrottle,
} from "./throttle";

function clock(start = 1_000_000) {
  let t = start;
  const waits: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    waits,
  };
}

function fakeRedis(c: { now: () => number }) {
  const slots = new Map<string, number>();
  const evals: unknown[][] = [];
  return {
    evals,
    client: async () => ({
      eval: async (script: string, numKeys: number, ...args: (string | number)[]) => {
        evals.push([script, numKeys, ...args]);
        const key = String(args[0]);
        const delay = Number(args[1]);
        const slot = Math.max(c.now(), slots.get(key) ?? 0);
        slots.set(key, slot + delay);
        return slot - c.now();
      },
    }),
  };
}

describe("LocalThrottle", () => {
  it("spaces requests to one host by the minimum delay", async () => {
    const c = clock();
    const t = new LocalThrottle(c.now, c.sleep);
    await t.acquire("a.test", 1000);
    await t.acquire("a.test", 1000);
    await t.acquire("a.test", 1000);
    expect(c.waits).toEqual([1000, 1000]);
  });

  it("does not delay a different host", async () => {
    const c = clock();
    const t = new LocalThrottle(c.now, c.sleep);
    await t.acquire("a.test", 1000);
    await t.acquire("b.test", 1000);
    expect(c.waits).toEqual([]);
  });

  it("does not wait once the delay has passed", async () => {
    const c = clock();
    const t = new LocalThrottle(c.now, c.sleep);
    await t.acquire("a.test", 1000);
    c.advance(1500);
    await t.acquire("a.test", 1000);
    expect(c.waits).toEqual([]);
  });
});

describe("RedisThrottle", () => {
  it("sends the atomic reserve script with a per-host key and sleeps the returned wait", async () => {
    const c = clock();
    const redis = fakeRedis(c);
    const t = new RedisThrottle({
      client: redis.client,
      fallback: new LocalThrottle(c.now, c.sleep),
      sleep: c.sleep,
      now: c.now,
    });
    await t.acquire("api.test", 1000);
    await t.acquire("api.test", 1000);
    expect(redis.evals[0]).toEqual([
      RESERVE_SLOT_SCRIPT,
      1,
      `${THROTTLE_KEY_PREFIX}api.test`,
      1000,
    ]);
    expect(c.waits).toEqual([1000]);
  });

  it("shares one rate across replicas that use the same Redis", async () => {
    const c = clock();
    const redis = fakeRedis(c);
    const replica = () =>
      new RedisThrottle({
        client: redis.client,
        fallback: new LocalThrottle(c.now, c.sleep),
        sleep: async () => undefined,
        now: c.now,
      });
    const waitsSeen: number[] = [];
    const spy = (t: RedisThrottle) => {
      const sleeps = jest.fn(async (ms: number) => void waitsSeen.push(ms));
      (t as unknown as { sleep: typeof sleeps }).sleep = sleeps;
      return t;
    };
    const a = spy(replica());
    const b = spy(replica());
    await Promise.all([
      a.acquire("api.test", 500),
      b.acquire("api.test", 500),
      a.acquire("api.test", 500),
      b.acquire("api.test", 500),
    ]);
    expect(waitsSeen.sort((x, y) => x - y)).toEqual([500, 1000, 1500]);
  });

  it("keeps hosts independent", async () => {
    const c = clock();
    const redis = fakeRedis(c);
    const t = new RedisThrottle({
      client: redis.client,
      fallback: new LocalThrottle(c.now, c.sleep),
      sleep: c.sleep,
      now: c.now,
    });
    await t.acquire("a.test", 1000);
    await t.acquire("b.test", 1000);
    expect(c.waits).toEqual([]);
  });

  it("falls back to the local limiter and logs once when Redis fails", async () => {
    const c = clock();
    const log = jest.fn<(m: string) => void>();
    const fallback = new LocalThrottle(c.now, c.sleep);
    const t = new RedisThrottle({
      client: async () => ({
        eval: async () => {
          throw new Error("ECONNREFUSED");
        },
      }),
      fallback,
      sleep: c.sleep,
      now: c.now,
      log,
      retryAfterMs: 10,
    });
    await t.acquire("a.test", 1000);
    await t.acquire("a.test", 1000);
    c.advance(50);
    await t.acquire("a.test", 1000);
    await t.acquire("a.test", 1000);
    expect(c.waits.length).toBeGreaterThan(0);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain("ECONNREFUSED");
  });

  it("does not hit Redis again until the retry window passes, then recovers", async () => {
    const c = clock();
    let healthy = false;
    const evalFn = jest.fn(async () => {
      if (!healthy) throw new Error("down");
      return 0;
    });
    const fallback: HostThrottle = { acquire: jest.fn(async () => undefined) };
    const t = new RedisThrottle({
      client: async () => ({ eval: evalFn }),
      fallback,
      sleep: c.sleep,
      now: c.now,
      log: () => undefined,
      retryAfterMs: 1000,
    });
    await t.acquire("a.test", 100);
    await t.acquire("a.test", 100);
    expect(evalFn).toHaveBeenCalledTimes(1);
    expect(fallback.acquire).toHaveBeenCalledTimes(2);
    healthy = true;
    c.advance(1001);
    await t.acquire("a.test", 100);
    expect(evalFn).toHaveBeenCalledTimes(2);
    expect(fallback.acquire).toHaveBeenCalledTimes(2);
  });

  it("falls back when Redis hangs past the timeout", async () => {
    const fallback: HostThrottle = { acquire: jest.fn(async () => undefined) };
    const t = new RedisThrottle({
      client: async () => ({ eval: () => new Promise<never>(() => undefined) }),
      fallback,
      log: () => undefined,
      timeoutMs: 20,
    });
    await t.acquire("a.test", 100);
    expect(fallback.acquire).toHaveBeenCalledTimes(1);
  });

  it("falls back on a malformed reply", async () => {
    const fallback: HostThrottle = { acquire: jest.fn(async () => undefined) };
    const t = new RedisThrottle({
      client: async () => ({ eval: async () => "oops" }),
      fallback,
      log: () => undefined,
    });
    await t.acquire("a.test", 100);
    expect(fallback.acquire).toHaveBeenCalledTimes(1);
  });
});

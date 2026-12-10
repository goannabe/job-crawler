import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "@jest/globals";
import { closeQueues, strictRedisClient } from "../queue";
import { RedisSpendStore } from "../services/apify-spend";
import { LocalThrottle, RedisThrottle, THROTTLE_KEY_PREFIX } from "../throttle";

const run = randomUUID().slice(0, 8);
const spendKey = `ujc:test:spend:${run}`;
const host = `redis-test-${run}.test`;

async function raw(script: string, ...keys: string[]) {
  return (await strictRedisClient()).eval(script, keys.length, ...keys);
}

afterAll(async () => {
  await raw(
    "return redis.call('DEL', KEYS[1], KEYS[2])",
    spendKey,
    `${THROTTLE_KEY_PREFIX}${host}`,
  );
  await closeQueues();
});

describe("RedisSpendStore against a real Redis", () => {
  const store = new RedisSpendStore();
  const TTL = 3600;

  it("lets only one of two concurrent reservations fit near the budget", async () => {
    const results = await Promise.all([
      store.reserve(spendKey, 3_000_000, 4_000_000, TTL),
      store.reserve(spendKey, 3_000_000, 4_000_000, TTL),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)!.usedMicro).toBe(3_000_000);
    expect(await store.get(spendKey)).toBe(3_000_000);
    expect(Number(await raw("return redis.call('TTL', KEYS[1])", spendKey))).toBeGreaterThan(0);
  });

  it("accepts a reservation that lands exactly on the budget", async () => {
    const res = await store.reserve(spendKey, 1_000_000, 4_000_000, TTL);
    expect(res).toEqual({ ok: true, usedMicro: 4_000_000 });
    expect((await store.reserve(spendKey, 1, 4_000_000, TTL)).ok).toBe(false);
  });

  it("settles by adjusting with a negative delta", async () => {
    expect(await store.adjust(spendKey, -1_500_000, TTL)).toBe(2_500_000);
    expect(await store.get(spendKey)).toBe(2_500_000);
    const again = await Promise.all([
      store.reserve(spendKey, 1_000_000, 4_000_000, TTL),
      store.reserve(spendKey, 1_000_000, 4_000_000, TTL),
    ]);
    expect(again.filter((r) => r.ok)).toHaveLength(1);
  });

  it("clamps the counter at zero when adjusted below it", async () => {
    expect(await store.adjust(spendKey, -100_000_000, TTL)).toBe(0);
    expect(await store.get(spendKey)).toBe(0);
    expect(Number(await raw("return redis.call('TTL', KEYS[1])", spendKey))).toBeGreaterThan(0);
  });
});

describe("RedisThrottle against a real Redis", () => {
  it("spaces slots for two instances sharing one host key", async () => {
    const make = () =>
      new RedisThrottle({ client: strictRedisClient, fallback: new LocalThrottle() });
    const a = make();
    const b = make();
    const start = Date.now();
    const times: number[] = [];
    await Promise.all(
      [a, b, a, b].map(async (t) => {
        await t.acquire(host, 250);
        times.push(Date.now() - start);
      }),
    );
    times.sort((x, y) => x - y);
    for (let i = 1; i < times.length; i++)
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(150);
    expect(times[3]!).toBeGreaterThanOrEqual(450);
  });
});

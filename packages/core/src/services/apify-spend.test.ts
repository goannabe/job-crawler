import { describe, expect, it } from "@jest/globals";
import { getApifySpend, RedisSpendStore, reserveApifyBudget } from "./apify-spend";

const unreachable = () =>
  new RedisSpendStore(async () => {
    throw new Error("redis connection timed out after 1000ms");
  });

describe("Apify spend when Redis is unreachable", () => {
  it("reports an unknown spend instead of throwing, for the settings page", async () => {
    const spend = await getApifySpend(unreachable(), new Date("2026-12-10T12:00:00Z"));
    expect(spend).toEqual({ usedUsd: null, budgetUsd: 4, month: "2026-12" });
  });

  it("does not grant a reservation, it throws so the caller can refuse the run", async () => {
    await expect(reserveApifyBudget({ limit: 10, store: unreachable() })).rejects.toThrow(
      "timed out",
    );
  });
});

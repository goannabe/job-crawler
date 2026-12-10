import { beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { SubscriptionRow } from "./billing";

let billingCheckoutSchema: typeof import("./billing").billingCheckoutSchema;
let checkoutSessionIdSchema: typeof import("./billing").checkoutSessionIdSchema;
let billingReturnUrl: typeof import("./billing").billingReturnUrl;
let isLiveSubscriptionStatus: typeof import("./billing").isLiveSubscriptionStatus;
let isSupporterStatus: typeof import("./billing").isSupporterStatus;
let pickCurrentSubscription: typeof import("./billing").pickCurrentSubscription;
let toSubscriptionView: typeof import("./billing").toSubscriptionView;

beforeAll(async () => {
  jest.resetModules();
  jest.doMock("../env", () => ({
    env: () => ({ BETTER_AUTH_URL: "https://app.example.com/some/path" }),
  }));
  ({
    billingCheckoutSchema,
    billingReturnUrl,
    checkoutSessionIdSchema,
    isLiveSubscriptionStatus,
    isSupporterStatus,
    pickCurrentSubscription,
    toSubscriptionView,
  } = await import("./billing"));
});

const row = (over: Partial<SubscriptionRow> & { at: string }): SubscriptionRow => ({
  status: "active",
  priceLookupKey: "supporter_monthly",
  currentPeriodEnd: new Date("2027-01-10T00:00:00Z"),
  cancelAtPeriodEnd: false,
  canceledAt: null,
  cancelAt: null,
  lastEventAt: new Date(over.at),
  ...over,
});

describe("status helpers", () => {
  it.each([
    ["active", true, true],
    ["trialing", true, true],
    ["past_due", false, true],
    ["canceled", false, false],
    ["incomplete", false, false],
    ["unpaid", false, false],
    ["paused", false, false],
  ])("%s: supporter=%s live=%s", (status, supporter, live) => {
    expect(isSupporterStatus(status)).toBe(supporter);
    expect(isLiveSubscriptionStatus(status)).toBe(live);
  });
});

describe("pickCurrentSubscription", () => {
  it("returns null for no rows", () => {
    expect(pickCurrentSubscription([])).toBeNull();
  });

  it("prefers a live subscription over a newer canceled one", () => {
    const live = row({ at: "2026-12-01T00:00:00Z" });
    const dead = row({ at: "2026-12-05T00:00:00Z", status: "canceled" });
    expect(pickCurrentSubscription([dead, live])).toBe(live);
  });

  it("picks the most recently updated when none is live", () => {
    const older = row({ at: "2026-11-01T00:00:00Z", status: "canceled" });
    const newer = row({ at: "2026-12-01T00:00:00Z", status: "canceled" });
    expect(pickCurrentSubscription([older, newer])).toBe(newer);
  });
});

describe("toSubscriptionView", () => {
  it("adds the supporter flag", () => {
    expect(toSubscriptionView(row({ at: "2026-12-01T00:00:00Z" })).supporter).toBe(true);
    expect(
      toSubscriptionView(row({ at: "2026-12-01T00:00:00Z", status: "past_due" })).supporter,
    ).toBe(false);
  });
});

describe("billingReturnUrl", () => {
  it("is built from the configured base URL origin", () => {
    expect(billingReturnUrl()).toBe("https://app.example.com/account/billing");
    expect(billingReturnUrl("success", "subscription")).toBe(
      "https://app.example.com/account/billing?checkout=success&mode=subscription",
    );
    expect(billingReturnUrl("success", "one_off")).toBe(
      "https://app.example.com/account/billing?checkout=success&mode=one_off&session_id={CHECKOUT_SESSION_ID}",
    );
    expect(billingReturnUrl("portal")).toBe(
      "https://app.example.com/account/billing?portal=return",
    );
    expect(billingReturnUrl("cancelled")).toBe(
      "https://app.example.com/account/billing?checkout=cancelled",
    );
  });
});

describe("billingCheckoutSchema", () => {
  it("accepts the two modes only", () => {
    expect(billingCheckoutSchema.safeParse({ mode: "subscription" }).success).toBe(true);
    expect(billingCheckoutSchema.safeParse({ mode: "one_off" }).success).toBe(true);
    expect(billingCheckoutSchema.safeParse({ mode: "lifetime" }).success).toBe(false);
    expect(billingCheckoutSchema.safeParse({}).success).toBe(false);
    expect(billingCheckoutSchema.safeParse({ mode: "one_off", price: "x" }).success).toBe(false);
  });
});

describe("checkoutSessionIdSchema", () => {
  it("accepts test-mode session ids only", () => {
    expect(checkoutSessionIdSchema.safeParse("cs_test_a1B2c3").success).toBe(true);
    for (const bad of [
      "cs_live_a1",
      "cs_test_",
      "cs_test_a b",
      "cs_test_a/../x",
      "x",
      "cs_test_a1\n",
    ])
      expect(checkoutSessionIdSchema.safeParse(bad).success).toBe(false);
  });
});

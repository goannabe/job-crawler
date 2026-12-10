import { describe, expect, it } from "@jest/globals";
import {
  hasChanged,
  isArrived,
  MAX_ATTEMPTS_CHECKOUT,
  MAX_ATTEMPTS_PORTAL,
  maxAttempts,
  parseReturn,
  pollDecision,
  toSnapshot,
  type BillingReturn,
  type BillingSnapshot,
} from "./billing-poll";

const empty: BillingSnapshot = { subscription: null, checkoutConfirmed: false };
const sub = (
  over: Partial<NonNullable<BillingSnapshot["subscription"]>> = {},
): BillingSnapshot => ({
  subscription: {
    status: "active",
    cancelAtPeriodEnd: false,
    cancelAt: null,
    currentPeriodEnd: "2027-01-12T00:00:00.000Z",
    ...over,
  },
  checkoutConfirmed: false,
});
const confirmed: BillingSnapshot = { subscription: null, checkoutConfirmed: true };

const subscription: BillingReturn = { kind: "checkout", mode: "subscription", sessionId: null };
const oneOff: BillingReturn = { kind: "checkout", mode: "one_off", sessionId: "cs_test_abc" };
const portal: BillingReturn = { kind: "portal", mode: null, sessionId: null };

describe("parseReturn", () => {
  it("reads the checkout and portal return parameters", () => {
    expect(parseReturn("success", "subscription", undefined, undefined)).toEqual(subscription);
    expect(parseReturn("success", "one_off", undefined, "cs_test_abc")).toEqual(oneOff);
    expect(parseReturn(undefined, undefined, "return", undefined)).toEqual(portal);
  });

  it("does not poll for a one-off return without a valid session id", () => {
    expect(parseReturn("success", "one_off", undefined, undefined)).toBeNull();
  });

  it("ignores cancelled, unknown and incomplete parameters", () => {
    expect(parseReturn("cancelled", undefined, undefined, undefined)).toBeNull();
    expect(parseReturn("success", undefined, undefined, undefined)).toBeNull();
    expect(parseReturn("success", "lifetime", undefined, undefined)).toBeNull();
    expect(parseReturn(undefined, "one_off", "nope", "cs_test_abc")).toBeNull();
  });
});

describe("toSnapshot", () => {
  it("normalises dates so server and client snapshots compare equal", () => {
    const a = toSnapshot({
      subscription: {
        status: "active",
        cancelAtPeriodEnd: false,
        cancelAt: null,
        currentPeriodEnd: new Date("2027-01-12T00:00:00Z"),
      },
      checkoutConfirmed: true,
    });
    const b = toSnapshot({
      subscription: {
        status: "active",
        cancelAtPeriodEnd: false,
        cancelAt: null,
        currentPeriodEnd: "2027-01-12T00:00:00.000Z",
      },
      checkoutConfirmed: true,
    });
    expect(a).toEqual(b);
    expect(hasChanged(a, b)).toBe(false);
  });

  it("defaults checkoutConfirmed to false", () => {
    expect(toSnapshot({ subscription: null }).checkoutConfirmed).toBe(false);
  });
});

describe("hasChanged", () => {
  it("is false for identical subscriptions and for none", () => {
    expect(hasChanged(sub(), sub())).toBe(false);
    expect(hasChanged(empty, empty)).toBe(false);
  });

  it.each([
    ["status", { status: "past_due" }],
    ["cancelAtPeriodEnd", { cancelAtPeriodEnd: true }],
    ["cancelAt", { cancelAt: "2027-01-12T00:00:00.000Z" }],
    ["currentPeriodEnd", { currentPeriodEnd: "2027-02-12T00:00:00.000Z" }],
  ])("detects a change in %s", (_name, over) => {
    expect(hasChanged(sub(), sub(over))).toBe(true);
  });

  it("detects a subscription appearing or disappearing", () => {
    expect(hasChanged(empty, sub())).toBe(true);
    expect(hasChanged(sub(), empty)).toBe(true);
  });
});

describe("isArrived", () => {
  it("subscription: only a live subscription counts", () => {
    expect(isArrived(subscription, empty, empty)).toBe(false);
    expect(isArrived(subscription, empty, sub({ status: "incomplete" }))).toBe(false);
    expect(isArrived(subscription, empty, sub({ status: "canceled" }))).toBe(false);
    expect(isArrived(subscription, empty, sub({ status: "active" }))).toBe(true);
    expect(isArrived(subscription, empty, sub({ status: "trialing" }))).toBe(true);
  });

  it("one-off: arrives exactly when the server confirms this checkout session", () => {
    expect(isArrived(oneOff, empty, empty)).toBe(false);
    expect(isArrived(oneOff, empty, confirmed)).toBe(true);
    expect(isArrived(oneOff, confirmed, confirmed)).toBe(true);
  });

  it("portal: arrives only when the subscription differs from the baseline", () => {
    expect(isArrived(portal, sub(), sub())).toBe(false);
    expect(isArrived(portal, sub(), sub({ cancelAtPeriodEnd: true }))).toBe(true);
    expect(isArrived(portal, empty, empty)).toBe(false);
  });
});

describe("pollDecision", () => {
  it("does not poll when the state is already there on first load", () => {
    expect(pollDecision(subscription, sub(), sub(), 0)).toBe("arrived");
    expect(pollDecision(oneOff, confirmed, confirmed, 0)).toBe("arrived");
  });

  it("always polls after the portal until something differs", () => {
    expect(pollDecision(portal, sub(), sub(), 0)).toBe("continue");
    expect(pollDecision(portal, sub(), sub({ status: "canceled" }), 3)).toBe("arrived");
  });

  it("continues while attempts remain and the state has not arrived", () => {
    for (let n = 1; n < MAX_ATTEMPTS_CHECKOUT; n++) {
      expect(pollDecision(subscription, empty, empty, n)).toBe("continue");
      expect(pollDecision(oneOff, empty, empty, n)).toBe("continue");
    }
  });

  it("times out after 12 checkout attempts (one minute) and 4 portal attempts (20 seconds)", () => {
    expect(MAX_ATTEMPTS_CHECKOUT).toBe(12);
    expect(MAX_ATTEMPTS_PORTAL).toBe(4);
    expect(pollDecision(subscription, empty, empty, 12)).toBe("timeout");
    expect(pollDecision(oneOff, empty, empty, 12)).toBe("timeout");
    expect(pollDecision(portal, sub(), sub(), 3)).toBe("continue");
    expect(pollDecision(portal, sub(), sub(), 4)).toBe("timeout");
    expect(maxAttempts(portal)).toBe(4);
  });

  it("counts a failed request as an attempt and keeps going", () => {
    expect(pollDecision(subscription, empty, null, 4)).toBe("continue");
    expect(pollDecision(subscription, empty, null, 12)).toBe("timeout");
  });

  it("prefers arrived over timeout on the last attempt", () => {
    expect(pollDecision(subscription, empty, sub(), 12)).toBe("arrived");
  });
});

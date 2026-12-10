import { describe, expect, it } from "@jest/globals";
import type Stripe from "stripe";
import {
  fromUnix,
  invoiceSubscriptionId,
  invoiceUserHint,
  refId,
  subscriptionFields,
} from "./stripe-mapping";
import { invoiceObject, subscriptionObject } from "./test-support/stripe-fixtures";

const asSub = (o: unknown) => o as Stripe.Subscription;
const asInvoice = (o: unknown) => o as Stripe.Invoice;

describe("refId", () => {
  it("reads ids from strings, expanded objects and nulls", () => {
    expect(refId("cus_1")).toBe("cus_1");
    expect(refId({ id: "cus_2" })).toBe("cus_2");
    expect(refId(null)).toBeNull();
    expect(refId(undefined)).toBeNull();
  });
});

describe("subscriptionFields", () => {
  it("reads the period end from the subscription item and the price lookup key", () => {
    const f = subscriptionFields(asSub(subscriptionObject({ periodEnd: 1_802_000_000 })));
    expect(f.status).toBe("active");
    expect(f.currentPeriodEnd).toEqual(fromUnix(1_802_000_000));
    expect(f.priceLookupKey).toBe("supporter_monthly");
    expect(f.cancelAtPeriodEnd).toBe(false);
    expect(f.canceledAt).toBeNull();
  });

  it("falls back to the top-level period end of older API versions", () => {
    const f = subscriptionFields(asSub(subscriptionObject({ legacyPeriodEnd: 1_803_000_000 })));
    expect(f.currentPeriodEnd).toEqual(fromUnix(1_803_000_000));
  });

  it("has no period end when neither shape carries one", () => {
    const sub = subscriptionObject() as { items: { data: { current_period_end?: number }[] } };
    delete sub.items.data[0]!.current_period_end;
    expect(subscriptionFields(asSub(sub)).currentPeriodEnd).toBeNull();
  });

  it("takes the latest period end across items", () => {
    const sub = subscriptionObject() as { items: { data: unknown[] } };
    sub.items.data.push({ current_period_end: 1_900_000_000, price: { lookup_key: null } });
    expect(subscriptionFields(asSub(sub)).currentPeriodEnd).toEqual(fromUnix(1_900_000_000));
  });

  it("reports a cancellation at period end, including a scheduled cancel_at", () => {
    expect(
      subscriptionFields(asSub(subscriptionObject({ cancelAtPeriodEnd: true }))).cancelAtPeriodEnd,
    ).toBe(true);
    const scheduled = { ...subscriptionObject(), cancel_at: 1_802_000_000 };
    expect(subscriptionFields(asSub(scheduled)).cancelAtPeriodEnd).toBe(true);
    const done = { ...subscriptionObject({ status: "canceled" }), cancel_at: 1_802_000_000 };
    expect(subscriptionFields(asSub(done)).cancelAtPeriodEnd).toBe(false);
  });

  it("stores the scheduled cancel_at date", () => {
    const scheduled = { ...subscriptionObject(), cancel_at: 1_802_500_000 };
    expect(subscriptionFields(asSub(scheduled)).cancelAt).toEqual(fromUnix(1_802_500_000));
    expect(subscriptionFields(asSub(subscriptionObject())).cancelAt).toBeNull();
  });

  it("maps canceled_at and a missing lookup key", () => {
    const f = subscriptionFields(
      asSub(subscriptionObject({ status: "canceled", canceledAt: 1_801_000_000, lookupKey: null })),
    );
    expect(f.canceledAt).toEqual(fromUnix(1_801_000_000));
    expect(f.priceLookupKey).toBeNull();
  });
});

describe("invoice helpers", () => {
  it("finds the subscription in parent.subscription_details", () => {
    expect(invoiceSubscriptionId(asInvoice(invoiceObject({ subscription: "sub_9" })))).toBe(
      "sub_9",
    );
  });

  it("finds the subscription on the top level for older API versions", () => {
    expect(
      invoiceSubscriptionId(asInvoice(invoiceObject({ subscription: "sub_8", legacy: true }))),
    ).toBe("sub_8");
  });

  it("returns null for an invoice without a subscription", () => {
    expect(invoiceSubscriptionId(asInvoice(invoiceObject({ subscription: null })))).toBeNull();
  });

  it("reads the userId hint from the subscription metadata", () => {
    expect(invoiceUserHint(asInvoice(invoiceObject({ metadata: { userId: "u-1" } })))).toBe("u-1");
    expect(invoiceUserHint(asInvoice(invoiceObject({ subscription: null })))).toBeNull();
  });
});

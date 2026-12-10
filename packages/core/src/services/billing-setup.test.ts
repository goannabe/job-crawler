import { describe, expect, it, jest } from "@jest/globals";
import type Stripe from "stripe";
import { assertTestKey, ensureStripeCatalog } from "./billing-setup";

interface Fake {
  stripe: Stripe;
  prices: { lookup_key: string }[];
  portal: object[];
  products: { name: string }[];
  priceCreates: Record<string, unknown>[];
  portalCreates: Record<string, unknown>[];
}

function fakeStripe(initial: { prices?: string[]; portal?: boolean } = {}): Fake {
  const prices = (initial.prices ?? []).map((k) => ({ id: `price_${k}`, lookup_key: k }));
  const portal = initial.portal ? [{ id: "bpc_1" }] : [];
  const products: { name: string }[] = [];
  const priceCreates: Record<string, unknown>[] = [];
  const portalCreates: Record<string, unknown>[] = [];
  const stripe = {
    prices: {
      list: jest.fn(async (p: { lookup_keys: string[] }) => ({
        data: prices.filter((x) => p.lookup_keys.includes(x.lookup_key)),
      })),
      create: jest.fn(async (p: Record<string, unknown>) => {
        priceCreates.push(p);
        const created = {
          id: `price_new_${priceCreates.length}`,
          lookup_key: p.lookup_key as string,
        };
        prices.push(created);
        return created;
      }),
    },
    products: {
      create: jest.fn(async (p: { name: string }) => {
        products.push(p);
        return { id: `prod_${products.length}` };
      }),
    },
    billingPortal: {
      configurations: {
        list: jest.fn(async () => ({ data: portal })),
        create: jest.fn(async (p: Record<string, unknown>) => {
          portalCreates.push(p);
          portal.push({ id: "bpc_new" });
          return { id: "bpc_new" };
        }),
      },
    },
  } as unknown as Stripe;
  return { stripe, prices, portal, products, priceCreates, portalCreates };
}

describe("assertTestKey", () => {
  it("accepts sk_test_ keys", () => {
    expect(assertTestKey("sk_test_abc")).toBe("sk_test_abc");
  });

  it.each([undefined, "", "sk_live_abc", "rk_test_abc"])("refuses %j", (key) => {
    expect(() => assertTestKey(key)).toThrow();
  });
});

describe("ensureStripeCatalog", () => {
  it("creates both products, GBP prices with lookup keys, and a portal configuration", async () => {
    const f = fakeStripe();
    const log = jest.fn();
    await ensureStripeCatalog(f.stripe, log);
    expect(f.products.map((p) => p.name)).toEqual(["Supporter", "Buy me a coffee"]);
    expect(f.priceCreates).toEqual([
      expect.objectContaining({
        currency: "gbp",
        unit_amount: 300,
        lookup_key: "supporter_monthly",
        recurring: { interval: "month" },
      }),
      expect.objectContaining({ currency: "gbp", unit_amount: 300, lookup_key: "coffee_one_off" }),
    ]);
    expect(f.priceCreates[1]).not.toHaveProperty("recurring");
    expect(f.portalCreates).toHaveLength(1);
    expect(f.portalCreates[0]).toMatchObject({
      features: {
        subscription_cancel: { enabled: true },
        payment_method_update: { enabled: true },
        invoice_history: { enabled: true },
      },
    });
  });

  it("is idempotent: a second run creates nothing", async () => {
    const f = fakeStripe();
    await ensureStripeCatalog(f.stripe, () => {});
    const before = [f.products.length, f.priceCreates.length, f.portalCreates.length];
    await ensureStripeCatalog(f.stripe, () => {});
    expect([f.products.length, f.priceCreates.length, f.portalCreates.length]).toEqual(before);
  });

  it("only creates what is missing", async () => {
    const f = fakeStripe({ prices: ["supporter_monthly"], portal: true });
    await ensureStripeCatalog(f.stripe, () => {});
    expect(f.products.map((p) => p.name)).toEqual(["Buy me a coffee"]);
    expect(f.portalCreates).toHaveLength(0);
  });
});

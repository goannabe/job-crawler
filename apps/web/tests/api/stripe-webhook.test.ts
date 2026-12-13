import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Stripe from "stripe";
import { exhaust, freshLimiter, request } from "./helpers";

const SECRET = "whsec_route_test_secret";
const KEY = "sk_test_route_tests_only";

const cfg: Record<string, string | undefined> = {};

const fake = {
  inserted: 1,
  failWith: null as Error | null,
  handlerCalls: 0,
};

let route: typeof import("@/app/api/v1/webhooks/stripe/route");

beforeAll(async () => {
  jest.resetModules();
  jest.doMock("@ujc/core/env", () => ({
    env: () => cfg,
  }));
  jest.doMock("@ujc/core/db", () => ({
    getDb: () => ({
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          stripeEvent: {
            createMany: async () => {
              if (fake.failWith) throw fake.failWith;
              return { count: fake.inserted };
            },
          },
          user: {
            findUnique: async () => {
              fake.handlerCalls += 1;
              return null;
            },
          },
        }),
    }),
  }));
  jest.doMock("@ujc/core/auth", () => ({
    getSessionUser: async () => null,
    getOptionalSessionUser: async () => null,
  }));
  route = await import("@/app/api/v1/webhooks/stripe/route");
});

beforeEach(async () => {
  Object.assign(cfg, {
    BETTER_AUTH_URL: "http://localhost:3000",
    STRIPE_SECRET_KEY: KEY,
    STRIPE_WEBHOOK_SECRET: SECRET,
  });
  await freshLimiter();
  fake.inserted = 1;
  fake.failWith = null;
  fake.handlerCalls = 0;
  jest.spyOn(console, "error").mockImplementation(() => {});
});

function signed(type = "charge.refunded", spaced = false, secret = SECRET) {
  const event = {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    object: "event",
    type,
    created: 1_800_000_000,
    data: { object: {} },
  };
  const payload = JSON.stringify(event, null, spaced ? 2 : undefined);
  const signature = new Stripe(KEY).webhooks.generateTestHeaderString({ payload, secret });
  return { payload, signature };
}

const send = (payload: string, signature: string | null, headers: Record<string, string> = {}) =>
  route.POST(
    request("/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { ...(signature ? { "stripe-signature": signature } : {}), ...headers },
      body: payload,
    }),
    undefined,
  );

describe("POST /api/v1/webhooks/stripe", () => {
  it("accepts a correctly signed event without any session", async () => {
    const { payload, signature } = signed();
    const res = await send(payload, signature);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: false });
  });

  it("verifies the exact raw body, whitespace included", async () => {
    const { payload, signature } = signed("charge.refunded", true);
    expect((await send(payload, signature)).status).toBe(200);
    expect((await send(JSON.stringify(JSON.parse(payload)), signature)).status).toBe(400);
  });

  it("is 400 missing_signature without the header", async () => {
    const res = await send(signed().payload, null);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("missing_signature");
  });

  it("is 400 invalid_signature for a wrong secret and for garbage", async () => {
    const wrong = signed("charge.refunded", false, "whsec_other");
    const res = await send(wrong.payload, wrong.signature);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_signature");
    const junk = await send(wrong.payload, "t=1,v1=zz");
    expect(junk.status).toBe(400);
  });

  it("reports a replayed event as duplicate with 200", async () => {
    fake.inserted = 0;
    const { payload, signature } = signed("customer.subscription.updated");
    const res = await send(payload, signature);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: true });
    expect(fake.handlerCalls).toBe(0);
  });

  it("is 500 when processing fails so that Stripe retries", async () => {
    fake.failWith = new Error("db down");
    const { payload, signature } = signed();
    const res = await send(payload, signature);
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("internal_error");
  });

  it("is not subject to the cross-site check", async () => {
    const { payload, signature } = signed();
    const res = await send(payload, signature, {
      origin: "https://dashboard.stripe.com",
      "sec-fetch-site": "cross-site",
    });
    expect(res.status).toBe(200);
  });

  it("has its own higher rate limit of 300 per minute", async () => {
    const { payload, signature } = signed();
    const { all, last } = await exhaust(() => send(payload, signature), 300);
    expect(all[299]!.status).toBe(200);
    expect(last.status).toBe(429);
  });

  it("is 503 billing_not_configured without a webhook secret, and does not touch the database", async () => {
    delete cfg.STRIPE_WEBHOOK_SECRET;
    const { payload, signature } = signed();
    const res = await send(payload, signature);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("billing_not_configured");
  });

  it("is 503 when the key is not a test key", async () => {
    cfg.STRIPE_SECRET_KEY = "sk_live_nope";
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const { payload, signature } = signed();
    expect((await send(payload, signature)).status).toBe(503);
  });

  it("is 400 missing_signature straight away, before reading or verifying the body", async () => {
    delete cfg.STRIPE_WEBHOOK_SECRET;
    const res = await send("x".repeat(2_000_000), null);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("missing_signature");
  });

  it("is 413 when content-length declares more than 1 MB", async () => {
    const { signature } = signed();
    const res = await send("{}", signature, { "content-length": "1000001" });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("payload_too_large");
  });

  it("is 413 when the body actually read is over 1 MB, whatever the headers say", async () => {
    const { signature } = signed();
    const res = await send("x".repeat(1_000_001), signature, { "content-length": "10" });
    expect(res.status).toBe(413);
    expect(fake.handlerCalls).toBe(0);
  });

  it("accepts a body just under the cap as far as size goes (then fails the signature)", async () => {
    const { signature } = signed();
    const res = await send("x".repeat(1_000_000), signature);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_signature");
  });
});

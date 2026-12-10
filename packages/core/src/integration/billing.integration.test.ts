import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import StripeSdk from "stripe";
import type Stripe from "stripe";
import { resetEnvCache } from "../env";
import {
  applyStripeEvent,
  createCheckoutSession,
  createPortalSession,
  getBillingOverview,
  handleStripeWebhook,
  isSupporter,
} from "../services";
import { setStripeClient } from "../stripe-client";
import {
  invoiceObject,
  makeEvent,
  nextId,
  sessionObject,
  signedPayload,
  subscriptionObject,
  TEST_SECRET_KEY,
  TEST_WEBHOOK_SECRET,
} from "../test-support/stripe-fixtures";
import { createUser, db, disconnect, resetDb } from "./helpers";

const saved = { ...process.env };
const T0 = 1_800_000_000;

function setEnv(over: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCache();
}

beforeAll(() =>
  setEnv({
    STRIPE_SECRET_KEY: TEST_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    BETTER_AUTH_URL: "https://app.example.test",
  }),
);
beforeEach(resetDb);
afterEach(() => {
  setStripeClient(undefined);
  jest.restoreAllMocks();
});
afterAll(async () => {
  process.env = saved;
  resetEnvCache();
  await disconnect();
});

async function linkedUser(email = "a@example.com", customer = "cus_1") {
  const u = await createUser(email);
  await db().user.update({ where: { id: u.id }, data: { stripeCustomerId: customer } });
  return u;
}

const subEvent = (
  type: string,
  over: Parameters<typeof subscriptionObject>[0] = {},
  created = T0,
) => makeEvent(type, subscriptionObject(over), { created });

const eventCount = () => db().stripeEvent.count();

describe("checkout.session.completed", () => {
  it("records a one-off payment for the user in client_reference_id and links the customer", async () => {
    const u = await createUser("a@example.com");
    const out = await applyStripeEvent(
      makeEvent(
        "checkout.session.completed",
        sessionObject({
          id: "cs_a",
          customer: "cus_new",
          clientReferenceId: u.id,
          paymentIntent: "pi_a",
        }),
      ),
    );
    expect(out).toBe("processed");
    const payments = await db().payment.findMany();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      userId: u.id,
      kind: "one_off",
      amount: 300,
      currency: "gbp",
      status: "paid",
      stripeCheckoutSessionId: "cs_a",
      stripePaymentIntentId: "pi_a",
      stripeInvoiceId: null,
    });
    expect(payments[0]!.createdAt).toEqual(new Date(T0 * 1000));
    expect((await db().user.findUnique({ where: { id: u.id } }))!.stripeCustomerId).toBe("cus_new");
  });

  it("finds the user through the stored customer id when there is no client_reference_id", async () => {
    const u = await linkedUser();
    await applyStripeEvent(makeEvent("checkout.session.completed", sessionObject()));
    expect((await db().payment.findFirstOrThrow()).userId).toBe(u.id);
  });

  it("marks an unpaid session as pending", async () => {
    await linkedUser();
    await applyStripeEvent(
      makeEvent("checkout.session.completed", sessionObject({ paymentStatus: "unpaid" })),
    );
    expect((await db().payment.findFirstOrThrow()).status).toBe("pending");
  });

  it("links the customer for a subscription checkout without creating a payment", async () => {
    const u = await createUser("a@example.com");
    await applyStripeEvent(
      makeEvent(
        "checkout.session.completed",
        sessionObject({
          mode: "subscription",
          customer: "cus_sub",
          clientReferenceId: u.id,
          paymentIntent: null,
        }),
      ),
    );
    expect(await db().payment.count()).toBe(0);
    expect((await db().user.findUnique({ where: { id: u.id } }))!.stripeCustomerId).toBe("cus_sub");
  });

  it("does not replace a customer that is already linked", async () => {
    const u = await linkedUser("a@example.com", "cus_original");
    await applyStripeEvent(
      makeEvent(
        "checkout.session.completed",
        sessionObject({
          mode: "subscription",
          customer: "cus_other",
          clientReferenceId: u.id,
          paymentIntent: null,
        }),
      ),
    );
    expect((await db().user.findUnique({ where: { id: u.id } }))!.stripeCustomerId).toBe(
      "cus_original",
    );
  });
});

describe("customer.subscription.*", () => {
  it("creates the row from subscription.created", async () => {
    const u = await linkedUser();
    await applyStripeEvent(
      subEvent("customer.subscription.created", { periodEnd: T0 + 2_592_000 }),
    );
    const row = await db().subscription.findFirstOrThrow();
    expect(row).toMatchObject({
      userId: u.id,
      stripeSubscriptionId: "sub_1",
      status: "active",
      priceLookupKey: "supporter_monthly",
      cancelAtPeriodEnd: false,
      canceledAt: null,
    });
    expect(row.currentPeriodEnd).toEqual(new Date((T0 + 2_592_000) * 1000));
    expect(row.lastEventAt).toEqual(new Date(T0 * 1000));
  });

  it("updates the same row on subscription.updated (cancel at period end)", async () => {
    await linkedUser();
    await applyStripeEvent(subEvent("customer.subscription.created"));
    await applyStripeEvent(
      subEvent("customer.subscription.updated", { cancelAtPeriodEnd: true }, T0 + 60),
    );
    const rows = await db().subscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
  });

  it("marks the subscription canceled on subscription.deleted", async () => {
    await linkedUser();
    await applyStripeEvent(subEvent("customer.subscription.created"));
    await applyStripeEvent(
      subEvent(
        "customer.subscription.deleted",
        { status: "canceled", canceledAt: T0 + 100 },
        T0 + 100,
      ),
    );
    const row = await db().subscription.findFirstOrThrow();
    expect(row.status).toBe("canceled");
    expect(row.canceledAt).toEqual(new Date((T0 + 100) * 1000));
  });

  it("ignores an older event that arrives after a newer one", async () => {
    await linkedUser();
    await applyStripeEvent(
      subEvent("customer.subscription.deleted", { status: "canceled" }, T0 + 500),
    );
    const out = await applyStripeEvent(
      subEvent("customer.subscription.updated", { status: "active" }, T0 + 100),
    );
    expect(out).toBe("processed");
    const row = await db().subscription.findFirstOrThrow();
    expect(row.status).toBe("canceled");
    expect(row.lastEventAt).toEqual(new Date((T0 + 500) * 1000));
    expect(await eventCount()).toBe(2);
  });

  it("applies events delivered in order after an out-of-order one", async () => {
    await linkedUser();
    await applyStripeEvent(
      subEvent("customer.subscription.updated", { status: "past_due" }, T0 + 200),
    );
    await applyStripeEvent(
      subEvent("customer.subscription.created", { status: "active" }, T0 + 100),
    );
    await applyStripeEvent(
      subEvent("customer.subscription.updated", { status: "active" }, T0 + 300),
    );
    expect((await db().subscription.findFirstOrThrow()).status).toBe("active");
  });

  it("falls back to the userId metadata and links the customer", async () => {
    const u = await createUser("a@example.com");
    await applyStripeEvent(
      subEvent("customer.subscription.created", {
        customer: "cus_meta",
        metadata: { userId: u.id },
      }),
    );
    expect((await db().subscription.findFirstOrThrow()).userId).toBe(u.id);
    expect((await db().user.findUnique({ where: { id: u.id } }))!.stripeCustomerId).toBe(
      "cus_meta",
    );
  });

  it("acknowledges an unknown customer without crashing or writing rows", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const e = subEvent("customer.subscription.created", { customer: "cus_nobody" });
    expect(await applyStripeEvent(e)).toBe("processed");
    expect(await db().subscription.count()).toBe(0);
    expect(await eventCount()).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("unknown customer"));
  });

  it("acknowledges a metadata userId that does not exist", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await applyStripeEvent(
      subEvent("customer.subscription.created", {
        customer: "cus_x",
        metadata: { userId: "ghost" },
      }),
    );
    expect(await db().subscription.count()).toBe(0);
    expect(await eventCount()).toBe(1);
  });
});

describe("invoice events", () => {
  it("records a subscription payment on invoice.paid", async () => {
    const u = await linkedUser();
    await applyStripeEvent(
      makeEvent("invoice.paid", invoiceObject({ id: "in_a", amountPaid: 300 })),
    );
    const p = await db().payment.findFirstOrThrow();
    expect(p).toMatchObject({
      userId: u.id,
      kind: "subscription",
      stripeInvoiceId: "in_a",
      amount: 300,
      currency: "gbp",
      status: "paid",
    });
  });

  it("reads the subscription from older invoice shapes too", async () => {
    await linkedUser();
    await applyStripeEvent(makeEvent("invoice.paid", invoiceObject({ legacy: true })));
    expect(await db().payment.count()).toBe(1);
  });

  it("ignores zero-amount invoices and invoices without a subscription", async () => {
    await linkedUser();
    await applyStripeEvent(makeEvent("invoice.paid", invoiceObject({ id: "in_0", amountPaid: 0 })));
    await applyStripeEvent(
      makeEvent("invoice.paid", invoiceObject({ id: "in_n", subscription: null })),
    );
    expect(await db().payment.count()).toBe(0);
  });

  it("records a failed payment and leaves the subscription state to the subscription events", async () => {
    await linkedUser();
    await applyStripeEvent(subEvent("customer.subscription.created", {}, T0));
    await applyStripeEvent(
      makeEvent("invoice.payment_failed", invoiceObject({ id: "in_f", amountDue: 300 }), {
        created: T0 + 100,
      }),
    );
    expect(await db().payment.findFirstOrThrow()).toMatchObject({
      status: "failed",
      amount: 300,
      kind: "subscription",
    });
    expect((await db().subscription.findFirstOrThrow()).status).toBe("active");
    await applyStripeEvent(
      subEvent("customer.subscription.updated", { status: "past_due" }, T0 + 200),
    );
    expect((await db().subscription.findFirstOrThrow()).status).toBe("past_due");
  });

  it("turns a failed invoice into paid when Stripe retries successfully", async () => {
    await linkedUser();
    await applyStripeEvent(makeEvent("invoice.payment_failed", invoiceObject({ id: "in_r" })));
    await applyStripeEvent(makeEvent("invoice.paid", invoiceObject({ id: "in_r" })));
    const payments = await db().payment.findMany();
    expect(payments).toHaveLength(1);
    expect(payments[0]!.status).toBe("paid");
  });

  it("does not turn a paid invoice back into failed", async () => {
    await linkedUser();
    await applyStripeEvent(makeEvent("invoice.paid", invoiceObject({ id: "in_p" })));
    await applyStripeEvent(makeEvent("invoice.payment_failed", invoiceObject({ id: "in_p" })));
    expect((await db().payment.findFirstOrThrow()).status).toBe("paid");
  });
});

describe("idempotency and failure handling", () => {
  it("treats a replayed event as a no-op", async () => {
    await linkedUser();
    const e = makeEvent("invoice.paid", invoiceObject({ id: "in_dup" }));
    expect(await applyStripeEvent(e)).toBe("processed");
    await db().payment.updateMany({ data: { amount: 999 } });
    expect(await applyStripeEvent(e)).toBe("duplicate");
    expect(await db().payment.count()).toBe(1);
    expect((await db().payment.findFirstOrThrow()).amount).toBe(999);
    expect(await eventCount()).toBe(1);
  });

  it("processes only once when the same event arrives concurrently", async () => {
    await linkedUser();
    const e = subEvent("customer.subscription.created");
    const results = await Promise.all([
      applyStripeEvent(e),
      applyStripeEvent(e),
      applyStripeEvent(e),
    ]);
    expect([...results].sort()).toEqual(["duplicate", "duplicate", "processed"]);
    expect(await db().subscription.count()).toBe(1);
    expect(await eventCount()).toBe(1);
  });

  it("records unknown event types and acknowledges them", async () => {
    const e = makeEvent("charge.refunded", { id: "ch_1" });
    expect(await applyStripeEvent(e)).toBe("processed");
    expect(await db().stripeEvent.findUnique({ where: { id: e.id } })).toMatchObject({
      type: "charge.refunded",
    });
    expect(await applyStripeEvent(e)).toBe("duplicate");
  });

  it("rolls back the event id when a handler fails, so the retry is processed", async () => {
    const u = await linkedUser();
    await db().payment.create({
      data: {
        userId: u.id,
        kind: "one_off",
        stripePaymentIntentId: "pi_taken",
        amount: 300,
        currency: "gbp",
        status: "paid",
        createdAt: new Date(),
      },
    });
    const failing = makeEvent(
      "checkout.session.completed",
      sessionObject({ id: "cs_new", paymentIntent: "pi_taken" }),
    );
    await expect(applyStripeEvent(failing)).rejects.toThrow();
    expect(await db().stripeEvent.findUnique({ where: { id: failing.id } })).toBeNull();
    expect(await db().payment.count()).toBe(1);

    await db().payment.deleteMany();
    expect(await applyStripeEvent(failing)).toBe("processed");
    expect(await db().payment.count()).toBe(1);
    expect(await db().stripeEvent.findUnique({ where: { id: failing.id } })).not.toBeNull();
  });

  it("verifies the signature and applies the event end to end", async () => {
    fakeStripe();
    await linkedUser();
    const e = subEvent("customer.subscription.created");
    const { payload, signature } = signedPayload(e);
    expect(await handleStripeWebhook(payload, signature)).toBe("processed");
    expect(await handleStripeWebhook(payload, signature)).toBe("duplicate");
    expect(await db().subscription.count()).toBe(1);
  });

  it("changes nothing when the signature is bad", async () => {
    await linkedUser();
    const { payload } = signedPayload(subEvent("customer.subscription.created"));
    await expect(handleStripeWebhook(payload, "t=1,v1=bad")).rejects.toMatchObject({
      code: "invalid_signature",
    });
    await expect(handleStripeWebhook(payload, null)).rejects.toMatchObject({
      code: "missing_signature",
    });
    expect(await eventCount()).toBe(0);
    expect(await db().subscription.count()).toBe(0);
  });
});

describe("subscription webhooks fetch the current state from Stripe", () => {
  it("ends up active when created(incomplete) and updated(active) share a second and arrive in reverse", async () => {
    const f = fakeStripe();
    f.subscriptions.retrieve.mockResolvedValue(subscriptionObject({ status: "active" }));
    await linkedUser();
    const created = subEvent("customer.subscription.created", { status: "incomplete" }, T0);
    const updated = subEvent("customer.subscription.updated", { status: "active" }, T0);
    const a = signedPayload(updated);
    const b = signedPayload(created);
    expect(await handleStripeWebhook(a.payload, a.signature)).toBe("processed");
    expect(await handleStripeWebhook(b.payload, b.signature)).toBe("processed");
    expect((await db().subscription.findFirstOrThrow()).status).toBe("active");
    expect(f.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
    expect(await eventCount()).toBe(2);
  });

  it("stores the retrieved state, not the possibly stale event payload", async () => {
    const f = fakeStripe();
    f.subscriptions.retrieve.mockResolvedValue(
      subscriptionObject({ status: "active", cancelAtPeriodEnd: true }),
    );
    await linkedUser();
    const stale = subEvent("customer.subscription.updated", { status: "incomplete" }, T0);
    const { payload, signature } = signedPayload(stale);
    await handleStripeWebhook(payload, signature);
    expect(await db().subscription.findFirstOrThrow()).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
    });
  });

  it("stores the scheduled cancel_at date", async () => {
    const f = fakeStripe();
    f.subscriptions.retrieve.mockResolvedValue({
      ...subscriptionObject(),
      cancel_at: T0 + 5000,
    });
    await linkedUser();
    const { payload, signature } = signedPayload(subEvent("customer.subscription.updated", {}, T0));
    await handleStripeWebhook(payload, signature);
    const row = await db().subscription.findFirstOrThrow();
    expect(row.cancelAt).toEqual(new Date((T0 + 5000) * 1000));
    expect(row.cancelAtPeriodEnd).toBe(true);
    expect((await getBillingOverview(row.userId)).subscription!.cancelAt).toEqual(row.cancelAt);
  });

  it("fails without recording the event id when the retrieve fails, so Stripe retries", async () => {
    const f = fakeStripe();
    f.subscriptions.retrieve.mockRejectedValue(new Error("stripe is down"));
    await linkedUser();
    const e = subEvent("customer.subscription.created");
    const { payload, signature } = signedPayload(e);
    await expect(handleStripeWebhook(payload, signature)).rejects.toThrow("stripe is down");
    expect(await db().stripeEvent.findUnique({ where: { id: e.id } })).toBeNull();
    expect(await db().subscription.count()).toBe(0);
    f.subscriptions.retrieve.mockResolvedValue(subscriptionObject());
    expect(await handleStripeWebhook(payload, signature)).toBe("processed");
    expect(await db().subscription.count()).toBe(1);
  });

  it("logs and acknowledges when the subscription no longer exists in Stripe", async () => {
    const f = fakeStripe();
    const missing = Object.assign(
      new StripeSdk.errors.StripeInvalidRequestError({
        type: "invalid_request_error",
        code: "resource_missing",
        message: "No such subscription",
      }),
      {},
    );
    f.subscriptions.retrieve.mockRejectedValue(missing);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await linkedUser();
    const e = subEvent("customer.subscription.updated");
    const { payload, signature } = signedPayload(e);
    expect(await handleStripeWebhook(payload, signature)).toBe("processed");
    expect(await db().subscription.count()).toBe(0);
    expect(await db().stripeEvent.findUnique({ where: { id: e.id } })).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("no longer exists"));
  });

  it("does not call Stripe for other event types", async () => {
    const f = fakeStripe();
    await linkedUser();
    const { payload, signature } = signedPayload(
      makeEvent("invoice.paid", invoiceObject({ id: "in_x" })),
    );
    await handleStripeWebhook(payload, signature);
    expect(f.subscriptions.retrieve).not.toHaveBeenCalled();
  });
});

describe("getBillingOverview checkoutConfirmed", () => {
  it("is true only for the caller's own paid session", async () => {
    const a = await linkedUser("a@example.com", "cus_a");
    const b = await linkedUser("b@example.com", "cus_b");
    await applyStripeEvent(
      makeEvent(
        "checkout.session.completed",
        sessionObject({ id: "cs_test_aaa", customer: "cus_a", paymentIntent: "pi_a" }),
      ),
    );
    expect((await getBillingOverview(a.id, "cs_test_aaa")).checkoutConfirmed).toBe(true);
    expect((await getBillingOverview(a.id, "cs_test_other")).checkoutConfirmed).toBe(false);
    expect((await getBillingOverview(a.id)).checkoutConfirmed).toBe(false);
    expect((await getBillingOverview(b.id, "cs_test_aaa")).checkoutConfirmed).toBe(false);
  });

  it("is false while the session is only pending", async () => {
    const a = await linkedUser("a@example.com", "cus_a");
    await applyStripeEvent(
      makeEvent(
        "checkout.session.completed",
        sessionObject({ id: "cs_test_pend", customer: "cus_a", paymentStatus: "unpaid" }),
      ),
    );
    expect((await getBillingOverview(a.id, "cs_test_pend")).checkoutConfirmed).toBe(false);
  });
});

describe("getBillingOverview", () => {
  it("returns only the caller's subscription and payments, newest first", async () => {
    const a = await linkedUser("a@example.com", "cus_a");
    const b = await linkedUser("b@example.com", "cus_b");
    await applyStripeEvent(
      subEvent("customer.subscription.created", { customer: "cus_a", id: "sub_a" }),
    );
    await applyStripeEvent(
      subEvent("customer.subscription.created", {
        customer: "cus_b",
        id: "sub_b",
        status: "canceled",
      }),
    );
    await applyStripeEvent(
      makeEvent("invoice.paid", invoiceObject({ id: "in_a1", customer: "cus_a", created: T0 }), {
        created: T0,
      }),
    );
    await applyStripeEvent(
      makeEvent(
        "invoice.paid",
        invoiceObject({ id: "in_a2", customer: "cus_a", created: T0 + 1000 }),
        { created: T0 + 1000 },
      ),
    );
    await applyStripeEvent(
      makeEvent("invoice.paid", invoiceObject({ id: "in_b1", customer: "cus_b" })),
    );

    const viewA = await getBillingOverview(a.id);
    expect(viewA.supporter).toBe(true);
    expect(viewA.canManage).toBe(true);
    expect(viewA.subscription).toMatchObject({
      status: "active",
      supporter: true,
      cancelAtPeriodEnd: false,
    });
    expect(viewA.subscription!.currentPeriodEnd).toEqual(new Date(1_802_000_000 * 1000));
    expect(viewA.payments).toHaveLength(2);
    expect(viewA.payments.map((p) => p.createdAt.getTime())).toEqual([
      (T0 + 1000) * 1000,
      T0 * 1000,
    ]);
    expect(JSON.stringify(viewA)).not.toContain("sub_b");

    const viewB = await getBillingOverview(b.id);
    expect(viewB.supporter).toBe(false);
    expect(viewB.subscription!.status).toBe("canceled");
    expect(viewB.payments).toHaveLength(1);
    expect(await isSupporter(a.id)).toBe(true);
    expect(await isSupporter(b.id)).toBe(false);
  });

  it("is empty for a user who never paid", async () => {
    const u = await createUser("new@example.com");
    expect(await getBillingOverview(u.id)).toMatchObject({
      supporter: false,
      canManage: false,
      subscription: null,
      payments: [],
    });
  });
});

function fakeStripe() {
  const customers = {
    create: jest.fn(async (_p: unknown, _o?: unknown) => ({ id: nextId("cus_created") })),
  };
  const prices = {
    list: jest.fn(async (p: { lookup_keys: string[] }) => ({
      data: [{ id: `price_for_${p.lookup_keys[0]}` }],
    })),
  };
  const sessions = {
    create: jest.fn(async (_p: Record<string, unknown>) => ({
      url: "https://checkout.stripe.test/s/1",
    })),
  };
  const portal = {
    create: jest.fn(async (_p: Record<string, unknown>) => ({
      url: "https://billing.stripe.test/p/1",
    })),
  };
  const subscriptions = {
    list: jest.fn(async (_p: Record<string, unknown>) => ({ data: [] as { status: string }[] })),
    retrieve: jest.fn(async (_id: string): Promise<unknown> => subscriptionObject()),
  };
  const client = {
    customers,
    prices,
    subscriptions,
    checkout: { sessions },
    billingPortal: { sessions: portal },
    webhooks: new StripeSdk(TEST_SECRET_KEY).webhooks,
  } as unknown as Stripe;
  setStripeClient(client);
  return { customers, prices, sessions, portal, subscriptions };
}

describe("createCheckoutSession", () => {
  it("creates a customer once, reuses it, and builds URLs from the configured base URL", async () => {
    const f = fakeStripe();
    const u = await createUser("a@example.com");

    const first = await createCheckoutSession(u.id, "subscription");
    expect(first).toEqual({ url: "https://checkout.stripe.test/s/1" });
    expect(f.customers.create).toHaveBeenCalledTimes(1);
    expect(f.customers.create.mock.calls[0]![0]).toMatchObject({
      email: "a@example.com",
      metadata: { userId: u.id },
    });
    expect(f.customers.create.mock.calls[0]![1]).toEqual({
      idempotencyKey: `ujc-customer-${u.id}`,
    });

    const stored = (await db().user.findUnique({ where: { id: u.id } }))!.stripeCustomerId;
    expect(stored).toMatch(/^cus_created/);
    const args = f.sessions.create.mock.calls[0]![0];
    expect(args).toMatchObject({
      mode: "subscription",
      customer: stored,
      allowed_payment_method_types: ["card"],
      client_reference_id: u.id,
      metadata: { userId: u.id },
      line_items: [{ price: "price_for_supporter_monthly", quantity: 1 }],
      success_url: "https://app.example.test/account/billing?checkout=success&mode=subscription",
      cancel_url: "https://app.example.test/account/billing?checkout=cancelled",
      subscription_data: { metadata: { userId: u.id } },
    });

    await createCheckoutSession(u.id, "one_off");
    expect(f.customers.create).toHaveBeenCalledTimes(1);
    expect(f.sessions.create.mock.calls[1]![0]).toMatchObject({
      mode: "payment",
      success_url:
        "https://app.example.test/account/billing?checkout=success&mode=one_off&session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "https://app.example.test/account/billing?checkout=cancelled",
      customer: stored,
      allowed_payment_method_types: ["card"],
      line_items: [{ price: "price_for_coffee_one_off", quantity: 1 }],
      payment_intent_data: { metadata: { userId: u.id } },
    });
    expect(f.sessions.create.mock.calls[1]![0]).not.toHaveProperty("subscription_data");
  });

  it.each(["active", "trialing", "past_due"])(
    "refuses a second subscription while one is %s",
    async (status) => {
      const f = fakeStripe();
      const u = await linkedUser();
      await applyStripeEvent(subEvent("customer.subscription.created", { status }));
      await expect(createCheckoutSession(u.id, "subscription")).rejects.toMatchObject({
        name: "ConflictError",
        code: "already_subscribed",
      });
      expect(f.sessions.create).not.toHaveBeenCalled();
    },
  );

  it("allows a new subscription after the old one ended, and a coffee while subscribed", async () => {
    const f = fakeStripe();
    const u = await linkedUser();
    await applyStripeEvent(subEvent("customer.subscription.created", { status: "canceled" }));
    await createCheckoutSession(u.id, "subscription");
    await applyStripeEvent(
      subEvent("customer.subscription.updated", { status: "active" }, T0 + 10),
    );
    await createCheckoutSession(u.id, "one_off");
    expect(f.sessions.create).toHaveBeenCalledTimes(2);
  });

  it("answers billing_not_configured when the Stripe prices are missing", async () => {
    const f = fakeStripe();
    f.prices.list.mockResolvedValueOnce({ data: [] });
    const u = await linkedUser();
    await expect(createCheckoutSession(u.id, "one_off")).rejects.toMatchObject({
      name: "ServiceUnavailableError",
      code: "billing_not_configured",
    });
  });

  it("answers billing_not_configured without a test key", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    setEnv({ STRIPE_SECRET_KEY: "sk_live_nope" });
    try {
      const u = await createUser("a@example.com");
      await expect(createCheckoutSession(u.id, "one_off")).rejects.toMatchObject({
        code: "billing_not_configured",
      });
    } finally {
      setEnv({ STRIPE_SECRET_KEY: TEST_SECRET_KEY });
    }
  });
});

describe("already subscribed according to Stripe", () => {
  it.each(["active", "trialing", "past_due"])(
    "refuses a subscription checkout when Stripe lists a %s subscription the webhook has not delivered yet",
    async (status) => {
      const f = fakeStripe();
      f.subscriptions.list.mockResolvedValue({ data: [{ status: "canceled" }, { status }] });
      const u = await linkedUser("a@example.com", "cus_known");
      await expect(createCheckoutSession(u.id, "subscription")).rejects.toMatchObject({
        name: "ConflictError",
        code: "already_subscribed",
      });
      expect(f.subscriptions.list).toHaveBeenCalledWith({
        customer: "cus_known",
        status: "all",
        limit: 10,
      });
      expect(f.sessions.create).not.toHaveBeenCalled();
    },
  );

  it("allows it when Stripe only lists ended subscriptions, and skips the call for one-off", async () => {
    const f = fakeStripe();
    f.subscriptions.list.mockResolvedValue({
      data: [{ status: "canceled" }, { status: "incomplete_expired" }],
    });
    const u = await linkedUser("a@example.com", "cus_known");
    await createCheckoutSession(u.id, "subscription");
    expect(f.sessions.create).toHaveBeenCalledTimes(1);
    f.subscriptions.list.mockClear();
    await createCheckoutSession(u.id, "one_off");
    expect(f.subscriptions.list).not.toHaveBeenCalled();
  });

  it("does not call Stripe's list for a user without a customer", async () => {
    const f = fakeStripe();
    const u = await createUser("a@example.com");
    await createCheckoutSession(u.id, "subscription");
    expect(f.subscriptions.list).not.toHaveBeenCalled();
  });
});

describe("createPortalSession", () => {
  it("refuses with no_customer for an account that never paid", async () => {
    const f = fakeStripe();
    const u = await createUser("a@example.com");
    await expect(createPortalSession(u.id)).rejects.toMatchObject({
      name: "ConflictError",
      code: "no_customer",
    });
    expect(f.portal.create).not.toHaveBeenCalled();
  });

  it("returns the portal URL for a customer, returning to the billing page", async () => {
    const f = fakeStripe();
    const u = await linkedUser("a@example.com", "cus_portal");
    expect(await createPortalSession(u.id)).toEqual({ url: "https://billing.stripe.test/p/1" });
    expect(f.portal.create).toHaveBeenCalledWith({
      customer: "cus_portal",
      return_url: "https://app.example.test/account/billing?portal=return",
    });
  });
});

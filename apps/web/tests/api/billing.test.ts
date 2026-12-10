import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { ADMIN_USER, exhaust, freshLimiter, mockEnv, NORMAL_USER, request, state } from "./helpers";

const createCheckoutSession = jest.fn<(userId: string, mode: string) => Promise<unknown>>();
const createPortalSession = jest.fn<(userId: string) => Promise<unknown>>();
const getBillingOverview = jest.fn<(userId: string, session?: string) => Promise<unknown>>();

let errors: typeof import("@ujc/core/errors");
let checkout: typeof import("@/app/api/v1/billing/checkout/route");
let portal: typeof import("@/app/api/v1/billing/portal/route");
let meBilling: typeof import("@/app/api/v1/me/billing/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  jest.doMock("@ujc/core/services", () => ({
    ...jest.requireActual<object>("@ujc/core/services"),
    createCheckoutSession,
    createPortalSession,
    getBillingOverview,
  }));
  errors = await import("@ujc/core/errors");
  checkout = await import("@/app/api/v1/billing/checkout/route");
  portal = await import("@/app/api/v1/billing/portal/route");
  meBilling = await import("@/app/api/v1/me/billing/route");
});

beforeEach(async () => {
  await freshLimiter();
  state.user = NORMAL_USER;
  for (const m of [createCheckoutSession, createPortalSession, getBillingOverview]) m.mockReset();
});

const post = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const startCheckout = (body: unknown, headers: Record<string, string> = {}) =>
  checkout.POST(post("/api/v1/billing/checkout", body, headers), undefined);

describe("POST /api/v1/billing/checkout", () => {
  it.each(["subscription", "one_off"])("returns the Checkout URL for mode %s", async (mode) => {
    createCheckoutSession.mockResolvedValue({ url: "https://checkout.stripe.test/s/1" });
    const res = await startCheckout({ mode });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s/1" });
    expect(createCheckoutSession).toHaveBeenCalledWith("user-1", mode);
  });

  it("is 401 when signed out and never calls the service", async () => {
    state.user = null;
    const res = await startCheckout({ mode: "one_off" });
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it.each([{ mode: "lifetime" }, {}, { mode: "one_off", extra: 1 }, "x"])(
    "is 400 for body %j",
    async (body) => {
      const res = await startCheckout(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_input");
      expect(createCheckoutSession).not.toHaveBeenCalled();
    },
  );

  it("is 400 for a body that is not JSON", async () => {
    const res = await checkout.POST(
      request("/api/v1/billing/checkout", { method: "POST", body: "nope" }),
      undefined,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_json");
  });

  it("is 409 already_subscribed", async () => {
    createCheckoutSession.mockRejectedValue(
      new errors.ConflictError("You already have a subscription", "already_subscribed"),
    );
    const res = await startCheckout({ mode: "subscription" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("already_subscribed");
  });

  it("is 503 billing_not_configured", async () => {
    createCheckoutSession.mockRejectedValue(
      new errors.ServiceUnavailableError("Payments are not configured", "billing_not_configured"),
    );
    const res = await startCheckout({ mode: "one_off" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: "billing_not_configured", message: "Payments are not configured" },
    });
  });

  it("is 502 when Stripe fails, without leaking details", async () => {
    createCheckoutSession.mockRejectedValue(
      new errors.UpstreamError("Stripe could not start the checkout", "billing_provider_error"),
    );
    const res = await startCheckout({ mode: "one_off" });
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("billing_provider_error");
  });

  it("refuses cross-site requests", async () => {
    const res = await startCheckout({ mode: "one_off" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("cross_site_request");
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it("shares the 60 per minute signed-in write limit", async () => {
    createCheckoutSession.mockResolvedValue({ url: "https://x.test" });
    const { last } = await exhaust(() => startCheckout({ mode: "one_off" }), 60);
    expect(last.status).toBe(429);
    expect(last.headers.get("retry-after")).not.toBeNull();
  });
});

describe("POST /api/v1/billing/portal", () => {
  const open = () => portal.POST(post("/api/v1/billing/portal"), undefined);

  it("returns the portal URL for the caller", async () => {
    createPortalSession.mockResolvedValue({ url: "https://billing.stripe.test/p/1" });
    const res = await open();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://billing.stripe.test/p/1" });
    expect(createPortalSession).toHaveBeenCalledWith("user-1");
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    expect((await open()).status).toBe(401);
    expect(createPortalSession).not.toHaveBeenCalled();
  });

  it("is 409 no_customer for someone who never paid", async () => {
    createPortalSession.mockRejectedValue(
      new errors.ConflictError("No billing history yet", "no_customer"),
    );
    const res = await open();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("no_customer");
  });

  it("is 503 billing_not_configured", async () => {
    createPortalSession.mockRejectedValue(
      new errors.ServiceUnavailableError("Payments are not configured", "billing_not_configured"),
    );
    const res = await open();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("billing_not_configured");
  });

  it("refuses cross-site requests", async () => {
    const res = await portal.POST(
      post("/api/v1/billing/portal", undefined, { "sec-fetch-site": "cross-site" }),
      undefined,
    );
    expect(res.status).toBe(403);
  });
});

describe("GET /api/v1/me/billing", () => {
  const overview = {
    configured: true,
    supporter: true,
    canManage: true,
    subscription: {
      status: "active",
      supporter: true,
      currentPeriodEnd: new Date("2027-01-10T00:00:00Z"),
      cancelAtPeriodEnd: false,
      canceledAt: null,
      priceLookupKey: "supporter_monthly",
    },
    payments: [
      {
        id: 2,
        kind: "subscription",
        amount: 300,
        currency: "gbp",
        status: "paid",
        createdAt: new Date("2026-12-10T10:00:00Z"),
      },
    ],
  };

  it("returns the overview of the signed-in user only", async () => {
    getBillingOverview.mockResolvedValue(overview);
    const res = await meBilling.GET(request("/api/v1/me/billing"), undefined);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.supporter).toBe(true);
    expect(body.subscription).toMatchObject({ status: "active", cancelAtPeriodEnd: false });
    expect(body.subscription.currentPeriodEnd).toBe("2027-01-10T00:00:00.000Z");
    expect(body.payments[0]).toMatchObject({ amount: 300, currency: "gbp", status: "paid" });
    expect(getBillingOverview).toHaveBeenCalledWith("user-1", undefined);
  });

  it("passes a valid checkout_session through and returns checkoutConfirmed", async () => {
    getBillingOverview.mockResolvedValue({ ...overview, checkoutConfirmed: true });
    const res = await meBilling.GET(
      request("/api/v1/me/billing?checkout_session=cs_test_a1B2"),
      undefined,
    );
    expect(res.status).toBe(200);
    expect((await res.json()).checkoutConfirmed).toBe(true);
    expect(getBillingOverview).toHaveBeenCalledWith("user-1", "cs_test_a1B2");
  });

  it.each(["cs_live_abc", "cs_test_", "nope", "cs_test_a%20b", "cs_test_a%2Fb"])(
    "is 400 for checkout_session=%s",
    async (value) => {
      const res = await meBilling.GET(
        request(`/api/v1/me/billing?checkout_session=${value}`),
        undefined,
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_input");
      expect(getBillingOverview).not.toHaveBeenCalled();
    },
  );

  it("asks for each user's own data, never another's", async () => {
    getBillingOverview.mockResolvedValue(overview);
    await meBilling.GET(request("/api/v1/me/billing"), undefined);
    state.user = ADMIN_USER;
    await meBilling.GET(request("/api/v1/me/billing"), undefined);
    expect(getBillingOverview.mock.calls.map((c) => c[0])).toEqual(["user-1", "admin-1"]);
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    const res = await meBilling.GET(request("/api/v1/me/billing"), undefined);
    expect(res.status).toBe(401);
    expect(getBillingOverview).not.toHaveBeenCalled();
  });
});

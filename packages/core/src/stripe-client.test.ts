import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const state: { env: Record<string, string | undefined> } = { env: {} };

let client: typeof import("./stripe-client");
let warn: ReturnType<typeof jest.spyOn>;

beforeEach(async () => {
  jest.resetModules();
  state.env = {};
  jest.doMock("./env", () => ({ env: () => state.env }));
  client = await import("./stripe-client");
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  client.setStripeClient(undefined);
  jest.dontMock("./env");
});

describe("stripe configuration", () => {
  it("is not configured without a key, and says so with billing_not_configured", () => {
    expect(client.isStripeConfigured()).toBe(false);
    expect(client.stripeSecretKey()).toBeNull();
    expect(() => client.getStripe()).toThrow(
      expect.objectContaining({ name: "ServiceUnavailableError", code: "billing_not_configured" }),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it("accepts an sk_test_ key", () => {
    state.env.STRIPE_SECRET_KEY = "sk_test_abc";
    expect(client.isStripeConfigured()).toBe(true);
    expect(client.getStripe()).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["sk_live_abc", "rk_test_abc", "pk_test_abc", "abc"])(
    "rejects %s, warns once and treats payments as not configured",
    (key) => {
      state.env.STRIPE_SECRET_KEY = key;
      expect(client.isStripeConfigured()).toBe(false);
      expect(client.isStripeConfigured()).toBe(false);
      expect(() => client.getStripe()).toThrow(
        expect.objectContaining({ code: "billing_not_configured" }),
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toContain("sk_test_");
      expect(String(warn.mock.calls[0]![0])).not.toContain(key);
    },
  );

  it("needs both a test key and a whsec_ secret for the webhook", () => {
    expect(() => client.requireWebhookSecret()).toThrow(
      expect.objectContaining({ code: "billing_not_configured" }),
    );
    state.env.STRIPE_SECRET_KEY = "sk_test_abc";
    expect(() => client.requireWebhookSecret()).toThrow(
      expect.objectContaining({ code: "billing_not_configured" }),
    );
    state.env.STRIPE_WEBHOOK_SECRET = "not-a-whsec";
    expect(() => client.requireWebhookSecret()).toThrow();
    state.env.STRIPE_WEBHOOK_SECRET = "whsec_abc";
    expect(client.requireWebhookSecret()).toBe("whsec_abc");
  });

  it("does not use the webhook secret when the key is live", () => {
    state.env.STRIPE_SECRET_KEY = "sk_live_abc";
    state.env.STRIPE_WEBHOOK_SECRET = "whsec_abc";
    expect(() => client.requireWebhookSecret()).toThrow(
      expect.objectContaining({ code: "billing_not_configured" }),
    );
  });
});

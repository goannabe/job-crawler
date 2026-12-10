import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  makeEvent,
  sessionObject,
  signedPayload,
  TEST_SECRET_KEY,
  TEST_WEBHOOK_SECRET,
} from "../test-support/stripe-fixtures";

const state: { env: Record<string, string | undefined> } = { env: {} };

let verifyStripeEvent: typeof import("./billing-webhook").verifyStripeEvent;
let setStripeClient: typeof import("../stripe-client").setStripeClient;

beforeEach(async () => {
  jest.resetModules();
  state.env = { STRIPE_SECRET_KEY: TEST_SECRET_KEY, STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET };
  jest.doMock("../env", () => ({ env: () => state.env }));
  ({ verifyStripeEvent } = await import("./billing-webhook"));
  ({ setStripeClient } = await import("../stripe-client"));
});

afterEach(() => {
  setStripeClient(undefined);
  jest.dontMock("../env");
});

const event = () => makeEvent("checkout.session.completed", sessionObject());

describe("verifyStripeEvent", () => {
  it("returns the event for a valid signature", () => {
    const e = event();
    const { payload, signature } = signedPayload(e);
    expect(verifyStripeEvent(payload, signature)).toMatchObject({ id: e.id, type: e.type });
  });

  it("rejects a missing signature header with 400 missing_signature", () => {
    const { payload } = signedPayload(event());
    expect(() => verifyStripeEvent(payload, null)).toThrow(
      expect.objectContaining({ name: "BadRequestError", code: "missing_signature" }),
    );
    expect(() => verifyStripeEvent(payload, "")).toThrow(
      expect.objectContaining({ code: "missing_signature" }),
    );
  });

  it("rejects a signature made with another secret", () => {
    const { payload, signature } = signedPayload(event(), "whsec_someone_else");
    expect(() => verifyStripeEvent(payload, signature)).toThrow(
      expect.objectContaining({ name: "BadRequestError", code: "invalid_signature" }),
    );
  });

  it("rejects a body that was changed after signing", () => {
    const { payload, signature } = signedPayload(event());
    expect(() => verifyStripeEvent(payload.replace("300", "1"), signature)).toThrow(
      expect.objectContaining({ code: "invalid_signature" }),
    );
  });

  it("rejects a garbage signature header", () => {
    const { payload } = signedPayload(event());
    expect(() => verifyStripeEvent(payload, "t=1,v1=abc")).toThrow(
      expect.objectContaining({ code: "invalid_signature" }),
    );
  });

  it("rejects a correctly signed but stale timestamp", () => {
    const stale = Math.floor(Date.now() / 1000) - 3600;
    const { payload, signature } = signedPayload(event(), TEST_WEBHOOK_SECRET, stale);
    expect(() => verifyStripeEvent(payload, signature)).toThrow(
      expect.objectContaining({ code: "invalid_signature" }),
    );
  });

  it("answers billing_not_configured when the webhook secret is missing", () => {
    delete state.env.STRIPE_WEBHOOK_SECRET;
    const { payload, signature } = signedPayload(event());
    expect(() => verifyStripeEvent(payload, signature)).toThrow(
      expect.objectContaining({ name: "ServiceUnavailableError", code: "billing_not_configured" }),
    );
  });

  it("answers billing_not_configured when the key is not a test key", () => {
    state.env.STRIPE_SECRET_KEY = "sk_live_nope";
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { payload, signature } = signedPayload(event());
    expect(() => verifyStripeEvent(payload, signature)).toThrow(
      expect.objectContaining({ code: "billing_not_configured" }),
    );
    warn.mockRestore();
  });
});

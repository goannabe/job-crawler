import Stripe from "stripe";

export const TEST_WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests";
export const TEST_SECRET_KEY = "sk_test_unit_tests_only";

let counter = 0;
export const nextId = (prefix: string) => `${prefix}_${++counter}`;

export function makeEvent(
  type: string,
  object: unknown,
  over: { id?: string; created?: number } = {},
): Stripe.Event {
  return {
    id: over.id ?? nextId("evt"),
    object: "event",
    type,
    created: over.created ?? 1_800_000_000,
    data: { object },
  } as unknown as Stripe.Event;
}

export function subscriptionObject(
  over: {
    id?: string;
    customer?: string;
    status?: string;
    periodEnd?: number;
    cancelAtPeriodEnd?: boolean;
    canceledAt?: number | null;
    lookupKey?: string | null;
    metadata?: Record<string, string>;
    legacyPeriodEnd?: number;
  } = {},
) {
  const base: Record<string, unknown> = {
    id: over.id ?? "sub_1",
    object: "subscription",
    customer: over.customer ?? "cus_1",
    status: over.status ?? "active",
    cancel_at_period_end: over.cancelAtPeriodEnd ?? false,
    canceled_at: over.canceledAt ?? null,
    metadata: over.metadata ?? {},
    items: {
      data:
        over.legacyPeriodEnd === undefined
          ? [
              {
                current_period_end: over.periodEnd ?? 1_802_000_000,
                price: {
                  lookup_key: over.lookupKey === undefined ? "supporter_monthly" : over.lookupKey,
                },
              },
            ]
          : [{ price: { lookup_key: "supporter_monthly" } }],
    },
  };
  if (over.legacyPeriodEnd !== undefined) base.current_period_end = over.legacyPeriodEnd;
  return base;
}

export function invoiceObject(
  over: {
    id?: string;
    customer?: string;
    subscription?: string | null;
    amountPaid?: number;
    amountDue?: number;
    created?: number;
    legacy?: boolean;
    metadata?: Record<string, string>;
  } = {},
) {
  const subscription = over.subscription === undefined ? "sub_1" : over.subscription;
  const base: Record<string, unknown> = {
    id: over.id ?? "in_1",
    object: "invoice",
    customer: over.customer ?? "cus_1",
    amount_paid: over.amountPaid ?? 300,
    amount_due: over.amountDue ?? 300,
    currency: "gbp",
    created: over.created ?? 1_800_000_000,
    parent: null,
  };
  if (subscription) {
    if (over.legacy) base.subscription = subscription;
    else
      base.parent = {
        type: "subscription_details",
        subscription_details: { subscription, metadata: over.metadata ?? {} },
      };
  }
  return base;
}

export function sessionObject(
  over: {
    id?: string;
    customer?: string | null;
    mode?: "payment" | "subscription";
    clientReferenceId?: string | null;
    paymentIntent?: string | null;
    amountTotal?: number;
    paymentStatus?: string;
    created?: number;
    metadata?: Record<string, string>;
  } = {},
) {
  return {
    id: over.id ?? "cs_1",
    object: "checkout.session",
    customer: over.customer === undefined ? "cus_1" : over.customer,
    mode: over.mode ?? "payment",
    client_reference_id: over.clientReferenceId ?? null,
    payment_intent: over.paymentIntent === undefined ? "pi_1" : over.paymentIntent,
    amount_total: over.amountTotal ?? 300,
    currency: "gbp",
    payment_status: over.paymentStatus ?? "paid",
    created: over.created ?? 1_800_000_000,
    metadata: over.metadata ?? {},
  };
}

export function signedPayload(
  event: Stripe.Event,
  secret = TEST_WEBHOOK_SECRET,
  timestamp?: number,
) {
  const payload = JSON.stringify(event);
  const signature = new Stripe(TEST_SECRET_KEY).webhooks.generateTestHeaderString({
    payload,
    secret,
    ...(timestamp === undefined ? {} : { timestamp }),
  });
  return { payload, signature };
}

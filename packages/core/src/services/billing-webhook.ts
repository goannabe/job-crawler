import { getDb, type Prisma } from "../db";
import { BadRequestError } from "../errors";
import {
  fromUnix,
  invoiceSubscriptionId,
  invoiceUserHint,
  refId,
  subscriptionFields,
} from "../stripe-mapping";
import Stripe from "stripe";
import { getStripe, requireWebhookSecret } from "../stripe-client";

type Tx = Prisma.TransactionClient;

export interface EventState {
  skip?: boolean;
  subscription?: Stripe.Subscription;
  at?: Date;
}

export type WebhookOutcome = "processed" | "duplicate";

export function verifyStripeEvent(rawBody: string, signature: string | null): Stripe.Event {
  const secret = requireWebhookSecret();
  if (!signature) throw new BadRequestError("Missing Stripe-Signature header", "missing_signature");
  try {
    return getStripe().webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new BadRequestError("Invalid Stripe signature", "invalid_signature");
  }
}

async function resolveUserId(
  tx: Tx,
  customerId: string | null,
  hint: string | null | undefined,
): Promise<string | null> {
  if (customerId) {
    const byCustomer = await tx.user.findUnique({
      where: { stripeCustomerId: customerId },
      select: { id: true },
    });
    if (byCustomer) return byCustomer.id;
  }
  if (!hint) return null;
  const byHint = await tx.user.findUnique({
    where: { id: hint },
    select: { id: true, stripeCustomerId: true },
  });
  if (!byHint) return null;
  if (customerId && !byHint.stripeCustomerId)
    await tx.user.updateMany({
      where: { id: byHint.id, stripeCustomerId: null },
      data: { stripeCustomerId: customerId },
    });
  return byHint.id;
}

function unknownCustomer(event: Stripe.Event, customerId: string | null): void {
  console.warn(
    `billing: ${event.type} ${event.id} is for an unknown customer (${customerId ?? "none"}); acknowledged without changes`,
  );
}

async function onCheckoutCompleted(tx: Tx, event: Stripe.Event): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  const customerId = refId(session.customer);
  const userId = await resolveUserId(
    tx,
    customerId,
    session.client_reference_id ?? session.metadata?.userId,
  );
  if (!userId) return unknownCustomer(event, customerId);
  if (session.mode !== "payment") return;

  const data = {
    userId,
    kind: "one_off" as const,
    stripePaymentIntentId: refId(session.payment_intent),
    amount: session.amount_total ?? 0,
    currency: session.currency ?? "gbp",
    status: session.payment_status === "paid" ? "paid" : "pending",
    createdAt: fromUnix(session.created),
  };
  await tx.payment.upsert({
    where: { stripeCheckoutSessionId: session.id },
    create: { ...data, stripeCheckoutSessionId: session.id },
    update: { status: data.status, amount: data.amount, currency: data.currency },
  });
}

async function onSubscriptionChanged(
  tx: Tx,
  event: Stripe.Event,
  state?: EventState,
): Promise<void> {
  if (state?.skip) return;
  const sub = state?.subscription ?? (event.data.object as Stripe.Subscription);
  const customerId = refId(sub.customer);
  const userId = await resolveUserId(tx, customerId, sub.metadata?.userId);
  if (!userId) return unknownCustomer(event, customerId);

  const f = subscriptionFields(sub);
  const at = state?.at ?? fromUnix(event.created);
  const changed = await tx.$executeRaw`
    INSERT INTO subscriptions (
      user_id, stripe_subscription_id, status, price_lookup_key, current_period_end,
      cancel_at_period_end, canceled_at, cancel_at, last_event_at
    ) VALUES (
      ${userId}, ${sub.id}, ${f.status}, ${f.priceLookupKey}, ${f.currentPeriodEnd},
      ${f.cancelAtPeriodEnd}, ${f.canceledAt}, ${f.cancelAt}, ${at}
    )
    ON CONFLICT (stripe_subscription_id) DO UPDATE SET
      status = EXCLUDED.status,
      price_lookup_key = EXCLUDED.price_lookup_key,
      current_period_end = EXCLUDED.current_period_end,
      cancel_at_period_end = EXCLUDED.cancel_at_period_end,
      canceled_at = EXCLUDED.canceled_at,
      cancel_at = EXCLUDED.cancel_at,
      last_event_at = EXCLUDED.last_event_at,
      updated_at = now()
    WHERE subscriptions.last_event_at <= EXCLUDED.last_event_at`;
  if (changed === 0)
    console.info(`billing: ignored out-of-order ${event.type} ${event.id} for ${sub.id}`);
}

async function onInvoicePaid(tx: Tx, event: Stripe.Event): Promise<void> {
  const invoice = event.data.object as Stripe.Invoice;
  if (!invoiceSubscriptionId(invoice) || !invoice.id) return;
  const customerId = refId(invoice.customer);
  const userId = await resolveUserId(tx, customerId, invoiceUserHint(invoice));
  if (!userId) return unknownCustomer(event, customerId);
  if (invoice.amount_paid <= 0) return;

  await tx.payment.upsert({
    where: { stripeInvoiceId: invoice.id },
    create: {
      userId,
      kind: "subscription",
      stripeInvoiceId: invoice.id,
      amount: invoice.amount_paid,
      currency: invoice.currency,
      status: "paid",
      createdAt: fromUnix(invoice.created),
    },
    update: { status: "paid", amount: invoice.amount_paid, currency: invoice.currency },
  });
}

async function onInvoicePaymentFailed(tx: Tx, event: Stripe.Event): Promise<void> {
  const invoice = event.data.object as Stripe.Invoice;
  if (!invoiceSubscriptionId(invoice) || !invoice.id) return;
  const customerId = refId(invoice.customer);
  const userId = await resolveUserId(tx, customerId, invoiceUserHint(invoice));
  if (!userId) return unknownCustomer(event, customerId);

  const existing = await tx.payment.findUnique({ where: { stripeInvoiceId: invoice.id } });
  if (!existing)
    await tx.payment.create({
      data: {
        userId,
        kind: "subscription",
        stripeInvoiceId: invoice.id,
        amount: invoice.amount_due,
        currency: invoice.currency,
        status: "failed",
        createdAt: fromUnix(invoice.created),
      },
    });
  else if (existing.status !== "paid")
    await tx.payment.update({ where: { id: existing.id }, data: { status: "failed" } });
}

async function dispatch(tx: Tx, event: Stripe.Event, state?: EventState): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
      return onCheckoutCompleted(tx, event);
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return onSubscriptionChanged(tx, event, state);
    case "invoice.paid":
      return onInvoicePaid(tx, event);
    case "invoice.payment_failed":
      return onInvoicePaymentFailed(tx, event);
    default:
      return;
  }
}

export async function applyStripeEvent(
  event: Stripe.Event,
  state?: EventState,
): Promise<WebhookOutcome> {
  return getDb().$transaction(async (tx) => {
    const inserted = await tx.stripeEvent.createMany({
      data: [{ id: event.id, type: event.type }],
      skipDuplicates: true,
    });
    if (inserted.count === 0) return "duplicate";
    await dispatch(tx, event, state);
    return "processed";
  });
}

export async function prefetchEventState(event: Stripe.Event): Promise<EventState | undefined> {
  if (!event.type.startsWith("customer.subscription.")) return undefined;
  const id = (event.data.object as { id?: string }).id;
  if (!id) return undefined;
  try {
    const subscription = await getStripe().subscriptions.retrieve(id);
    return { subscription, at: new Date() };
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError && err.code === "resource_missing") {
      console.warn(
        `billing: subscription ${id} for ${event.type} ${event.id} no longer exists in Stripe; acknowledged without changes`,
      );
      return { skip: true };
    }
    throw err;
  }
}

export async function handleStripeWebhook(
  rawBody: string,
  signature: string | null,
): Promise<WebhookOutcome> {
  const event = verifyStripeEvent(rawBody, signature);
  return applyStripeEvent(event, await prefetchEventState(event));
}

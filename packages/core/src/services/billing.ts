import Stripe from "stripe";
import { z } from "zod";
import { getDb } from "../db";
import { env } from "../env";
import { ConflictError, NotFoundError, ServiceUnavailableError, UpstreamError } from "../errors";
import { getStripe, isStripeConfigured } from "../stripe-client";

export const BILLING_MODES = ["subscription", "one_off"] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

export const billingCheckoutSchema = z.strictObject({ mode: z.enum(BILLING_MODES) });
export type BillingCheckoutInput = z.infer<typeof billingCheckoutSchema>;

export const CHECKOUT_SESSION_ID_PATTERN = /^cs_test_[A-Za-z0-9]+$/;
export const checkoutSessionIdSchema = z.string().regex(CHECKOUT_SESSION_ID_PATTERN);

export const BILLING_PLANS = {
  subscription: {
    lookupKey: "supporter_monthly",
    productName: "Supporter",
    description: "Monthly demo subscription. Nothing is locked behind it.",
    amount: 300,
    currency: "gbp",
    interval: "month",
  },
  one_off: {
    lookupKey: "coffee_one_off",
    productName: "Buy me a coffee",
    description: "One-off demo payment. Nothing is locked behind it.",
    amount: 300,
    currency: "gbp",
    interval: null,
  },
} as const;

export const SUPPORTER_STATUSES = ["active", "trialing"] as const;
export const LIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;

export function isSupporterStatus(status: string): boolean {
  return (SUPPORTER_STATUSES as readonly string[]).includes(status);
}

export function isLiveSubscriptionStatus(status: string): boolean {
  return (LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(status);
}

export interface SubscriptionRow {
  status: string;
  priceLookupKey: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  cancelAt: Date | null;
  lastEventAt: Date;
}

export function pickCurrentSubscription<T extends SubscriptionRow>(rows: T[]): T | null {
  if (rows.length === 0) return null;
  const byRecent = (a: T, b: T) => b.lastEventAt.getTime() - a.lastEventAt.getTime();
  const live = rows.filter((r) => isLiveSubscriptionStatus(r.status)).sort(byRecent);
  if (live.length > 0) return live[0]!;
  return [...rows].sort(byRecent)[0]!;
}

export interface SubscriptionView {
  status: string;
  supporter: boolean;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  cancelAt: Date | null;
  priceLookupKey: string | null;
}

export function toSubscriptionView(row: SubscriptionRow): SubscriptionView {
  return {
    status: row.status,
    supporter: isSupporterStatus(row.status),
    currentPeriodEnd: row.currentPeriodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    canceledAt: row.canceledAt,
    cancelAt: row.cancelAt,
    priceLookupKey: row.priceLookupKey,
  };
}

export interface PaymentView {
  id: number;
  kind: "subscription" | "one_off";
  amount: number;
  currency: string;
  status: string;
  createdAt: Date;
}

export interface BillingOverview {
  configured: boolean;
  supporter: boolean;
  canManage: boolean;
  checkoutConfirmed: boolean;
  subscription: SubscriptionView | null;
  payments: PaymentView[];
}

const PAYMENT_HISTORY_LIMIT = 100;

export async function getBillingOverview(
  userId: string,
  checkoutSessionId?: string,
): Promise<BillingOverview> {
  const db = getDb();
  const [user, subs, payments, confirmed] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { stripeCustomerId: true } }),
    db.subscription.findMany({ where: { userId } }),
    db.payment.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAYMENT_HISTORY_LIMIT,
    }),
    checkoutSessionId
      ? db.payment.findFirst({
          where: { userId, stripeCheckoutSessionId: checkoutSessionId, status: "paid" },
          select: { id: true },
        })
      : null,
  ]);
  const current = pickCurrentSubscription(subs);
  const subscription = current ? toSubscriptionView(current) : null;
  return {
    configured: isStripeConfigured(),
    supporter: subs.some((s) => isSupporterStatus(s.status)),
    canManage: Boolean(user?.stripeCustomerId),
    checkoutConfirmed: confirmed !== null,
    subscription,
    payments: payments.map((p) => ({
      id: p.id,
      kind: p.kind,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt,
    })),
  };
}

export async function isSupporter(userId: string): Promise<boolean> {
  const count = await getDb().subscription.count({
    where: { userId, status: { in: [...SUPPORTER_STATUSES] } },
  });
  return count > 0;
}

export function appBaseUrl(): string {
  return new URL(env().BETTER_AUTH_URL).origin;
}

export function billingReturnUrl(
  result?: "success" | "cancelled" | "portal",
  mode?: BillingMode,
): string {
  const url = new URL("/account/billing", appBaseUrl());
  if (result === "portal") url.searchParams.set("portal", "return");
  else if (result) url.searchParams.set("checkout", result);
  if (result === "success" && mode) url.searchParams.set("mode", mode);
  const base = url.toString();
  return result === "success" && mode === "one_off"
    ? `${base}&session_id={CHECKOUT_SESSION_ID}`
    : base;
}

async function stripeCall<T>(message: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError) {
      console.error(
        `billing: Stripe request failed (${err.type}${err.code ? `/${err.code}` : ""})`,
      );
      throw new UpstreamError(message, "billing_provider_error");
    }
    throw err;
  }
}

async function ensureCustomer(
  stripe: Stripe,
  user: { id: string; email: string; name: string; stripeCustomerId: string | null },
): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripeCall("Stripe could not create a customer", () =>
    stripe.customers.create(
      { email: user.email, name: user.name, metadata: { userId: user.id } },
      { idempotencyKey: `ujc-customer-${user.id}` },
    ),
  );
  const db = getDb();
  await db.user.updateMany({
    where: { id: user.id, stripeCustomerId: null },
    data: { stripeCustomerId: customer.id },
  });
  const fresh = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { stripeCustomerId: true },
  });
  return fresh.stripeCustomerId ?? customer.id;
}

async function findPriceId(stripe: Stripe, lookupKey: string): Promise<string> {
  const prices = await stripeCall("Stripe could not list prices", () =>
    stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 }),
  );
  const price = prices.data[0];
  if (!price)
    throw new ServiceUnavailableError(
      "The Stripe prices are missing. Run `npm run stripe:setup` first",
      "billing_not_configured",
    );
  return price.id;
}

export async function createCheckoutSession(
  userId: string,
  mode: BillingMode,
): Promise<{ url: string }> {
  const stripe = getStripe();
  const db = getDb();
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, stripeCustomerId: true },
  });
  if (!user) throw new NotFoundError("User not found", "user_not_found");

  if (mode === "subscription") {
    const live = await db.subscription.count({
      where: { userId, status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } },
    });
    let subscribed = live > 0;
    if (!subscribed && user.stripeCustomerId) {
      const customerId = user.stripeCustomerId;
      const remote = await stripeCall("Stripe could not list subscriptions", () =>
        stripe.subscriptions.list({ customer: customerId, status: "all", limit: 10 }),
      );
      subscribed = remote.data.some((s) => isLiveSubscriptionStatus(s.status));
    }
    if (subscribed)
      throw new ConflictError(
        "You already have a subscription. Manage it from the billing page",
        "already_subscribed",
      );
  }

  const customer = await ensureCustomer(stripe, user);
  const priceId = await findPriceId(stripe, BILLING_PLANS[mode].lookupKey);
  const metadata = { userId };
  const session = await stripeCall("Stripe could not start the checkout", () =>
    stripe.checkout.sessions.create({
      mode: mode === "subscription" ? "subscription" : "payment",
      customer,
      allowed_payment_method_types: ["card"],
      client_reference_id: userId,
      metadata,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: billingReturnUrl("success", mode),
      cancel_url: billingReturnUrl("cancelled"),
      ...(mode === "subscription"
        ? { subscription_data: { metadata } }
        : { payment_intent_data: { metadata } }),
    }),
  );
  if (!session.url)
    throw new UpstreamError("Stripe did not return a checkout URL", "billing_provider_error");
  return { url: session.url };
}

export async function createPortalSession(userId: string): Promise<{ url: string }> {
  const stripe = getStripe();
  const user = await getDb().user.findUnique({
    where: { id: userId },
    select: { stripeCustomerId: true },
  });
  if (!user?.stripeCustomerId)
    throw new ConflictError("There is no billing history for this account yet", "no_customer");
  const session = await stripeCall(
    "Stripe could not open the customer portal. Has `npm run stripe:setup` been run?",
    () =>
      stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId!,
        return_url: billingReturnUrl("portal"),
      }),
  );
  return { url: session.url };
}

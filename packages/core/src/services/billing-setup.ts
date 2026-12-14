import type Stripe from "stripe";
import { BILLING_PLANS } from "./billing";
import { TEST_KEY_PREFIX } from "../stripe-client";

export interface SetupLog {
  (message: string): void;
}

export function assertTestKey(key: string | undefined): string {
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set. Add a test-mode key to .env first.");
  if (!key.startsWith(TEST_KEY_PREFIX))
    throw new Error(`Refusing to run: STRIPE_SECRET_KEY must start with ${TEST_KEY_PREFIX}.`);
  return key;
}

async function ensurePrice(
  stripe: Stripe,
  plan: (typeof BILLING_PLANS)[keyof typeof BILLING_PLANS],
  log: SetupLog,
): Promise<string> {
  const found = await stripe.prices.list({ lookup_keys: [plan.lookupKey], active: true, limit: 1 });
  const existing = found.data[0];
  if (existing) {
    log(`price ${plan.lookupKey}: already exists (${existing.id})`);
    return existing.id;
  }
  const product = await stripe.products.create({
    name: plan.productName,
    description: plan.description,
    metadata: { app: "uk-job-crawler", lookupKey: plan.lookupKey },
  });
  const price = await stripe.prices.create({
    product: product.id,
    currency: plan.currency,
    unit_amount: plan.amount,
    lookup_key: plan.lookupKey,
    ...(plan.interval ? { recurring: { interval: plan.interval } } : {}),
  });
  log(`price ${plan.lookupKey}: created ${price.id} for product "${plan.productName}"`);
  return price.id;
}

async function ensurePortalConfiguration(stripe: Stripe, log: SetupLog): Promise<void> {
  const found = await stripe.billingPortal.configurations.list({ active: true, limit: 1 });
  if (found.data.length > 0) {
    log(`customer portal: configuration already exists (${found.data[0]!.id})`);
    return;
  }
  const created = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "Manage your Personal Job Tracker support" },
    features: {
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
    },
  });
  log(`customer portal: created configuration ${created.id}`);
}

export async function ensureStripeCatalog(
  stripe: Stripe,
  log: SetupLog = console.log,
): Promise<void> {
  await ensurePrice(stripe, BILLING_PLANS.subscription, log);
  await ensurePrice(stripe, BILLING_PLANS.one_off, log);
  await ensurePortalConfiguration(stripe, log);
}

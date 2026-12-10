import Stripe from "stripe";
import { env } from "./env";
import { ServiceUnavailableError } from "./errors";

export const TEST_KEY_PREFIX = "sk_test_";
export const WEBHOOK_SECRET_PREFIX = "whsec_";

const warned = new Set<string>();

function warnOnce(id: string, message: string): void {
  if (warned.has(id)) return;
  warned.add(id);
  console.warn(`billing: ${message}`);
}

export function stripeSecretKey(): string | null {
  const key = env().STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!key.startsWith(TEST_KEY_PREFIX)) {
    warnOnce(
      "key",
      `STRIPE_SECRET_KEY is not a test-mode key (it must start with ${TEST_KEY_PREFIX}). Payments are disabled.`,
    );
    return null;
  }
  return key;
}

export function stripeWebhookSecret(): string | null {
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!secret) return null;
  if (!secret.startsWith(WEBHOOK_SECRET_PREFIX)) {
    warnOnce(
      "webhook",
      `STRIPE_WEBHOOK_SECRET must start with ${WEBHOOK_SECRET_PREFIX} (copy it from "stripe listen"). The webhook endpoint is disabled.`,
    );
    return null;
  }
  return secret;
}

export function isStripeConfigured(): boolean {
  return stripeSecretKey() !== null;
}

export function notConfigured(): ServiceUnavailableError {
  return new ServiceUnavailableError(
    "Payments are not configured on this server",
    "billing_not_configured",
  );
}

const g = globalThis as unknown as { __ujcStripe?: { key: string; client: Stripe } };
let override: Stripe | undefined;

export function getStripe(): Stripe {
  if (override) return override;
  const key = stripeSecretKey();
  if (!key) throw notConfigured();
  if (g.__ujcStripe?.key !== key) {
    g.__ujcStripe = {
      key,
      client: new Stripe(key, {
        maxNetworkRetries: 2,
        timeout: 15_000,
        appInfo: { name: "uk-job-crawler" },
      }),
    };
  }
  return g.__ujcStripe.client;
}

export function setStripeClient(client: Stripe | undefined): void {
  override = client;
}

export function requireWebhookSecret(): string {
  const secret = stripeWebhookSecret();
  if (!secret || !isStripeConfigured()) throw notConfigured();
  return secret;
}

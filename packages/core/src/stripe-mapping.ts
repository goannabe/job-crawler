import type Stripe from "stripe";

type Ref = string | { id: string } | null | undefined;

export function refId(ref: Ref): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : ref.id;
}

export function fromUnix(seconds: number): Date {
  return new Date(seconds * 1000);
}

export interface SubscriptionFields {
  status: string;
  priceLookupKey: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  cancelAt: Date | null;
}

interface LegacySubscriptionShape {
  current_period_end?: number | null;
  cancel_at?: number | null;
}

export function subscriptionFields(sub: Stripe.Subscription): SubscriptionFields {
  const legacy = sub as unknown as LegacySubscriptionShape;
  const items = sub.items?.data ?? [];
  const ends = items
    .map((i) => i.current_period_end)
    .filter((n): n is number => typeof n === "number");
  if (ends.length === 0 && typeof legacy.current_period_end === "number")
    ends.push(legacy.current_period_end);
  const end = ends.length > 0 ? Math.max(...ends) : null;
  const scheduledCancel = typeof legacy.cancel_at === "number" && sub.status !== "canceled";
  return {
    status: sub.status,
    priceLookupKey: items[0]?.price?.lookup_key ?? null,
    currentPeriodEnd: end === null ? null : fromUnix(end),
    cancelAtPeriodEnd: sub.cancel_at_period_end === true || scheduledCancel,
    canceledAt: typeof sub.canceled_at === "number" ? fromUnix(sub.canceled_at) : null,
    cancelAt: typeof legacy.cancel_at === "number" ? fromUnix(legacy.cancel_at) : null,
  };
}

interface LegacyInvoiceShape {
  subscription?: Ref;
}

export function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const modern = refId(invoice.parent?.subscription_details?.subscription as Ref);
  if (modern) return modern;
  return refId((invoice as unknown as LegacyInvoiceShape).subscription);
}

export function invoiceUserHint(invoice: Stripe.Invoice): string | null {
  return invoice.parent?.subscription_details?.metadata?.userId ?? null;
}

export const POLL_INTERVAL_MS = 5000;
export const MAX_ATTEMPTS_CHECKOUT = 12;
export const MAX_ATTEMPTS_PORTAL = 4;

export type ReturnKind = "checkout" | "portal";
export type CheckoutMode = "subscription" | "one_off";

export interface BillingReturn {
  kind: ReturnKind;
  mode: CheckoutMode | null;
  sessionId: string | null;
}

export interface SnapshotInput {
  subscription: {
    status: string;
    cancelAtPeriodEnd: boolean;
    cancelAt: Date | string | null;
    currentPeriodEnd: Date | string | null;
  } | null;
  checkoutConfirmed?: boolean;
}

export interface BillingSnapshot {
  subscription: {
    status: string;
    cancelAtPeriodEnd: boolean;
    cancelAt: string | null;
    currentPeriodEnd: string | null;
  } | null;
  checkoutConfirmed: boolean;
}

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());

export function toSnapshot(input: SnapshotInput): BillingSnapshot {
  return {
    subscription: input.subscription && {
      status: input.subscription.status,
      cancelAtPeriodEnd: input.subscription.cancelAtPeriodEnd,
      cancelAt: iso(input.subscription.cancelAt),
      currentPeriodEnd: iso(input.subscription.currentPeriodEnd),
    },
    checkoutConfirmed: input.checkoutConfirmed === true,
  };
}

export function parseReturn(
  checkout: string | undefined,
  mode: string | undefined,
  portal: string | undefined,
  validSessionId: string | undefined,
): BillingReturn | null {
  if (portal === "return") return { kind: "portal", mode: null, sessionId: null };
  if (checkout !== "success") return null;
  if (mode === "subscription") return { kind: "checkout", mode, sessionId: null };
  if (mode === "one_off" && validSessionId)
    return { kind: "checkout", mode, sessionId: validSessionId };
  return null;
}

export function hasChanged(a: BillingSnapshot, b: BillingSnapshot): boolean {
  const x = a.subscription;
  const y = b.subscription;
  if (x === null || y === null) return x !== y;
  return (
    x.status !== y.status ||
    x.cancelAtPeriodEnd !== y.cancelAtPeriodEnd ||
    x.cancelAt !== y.cancelAt ||
    x.currentPeriodEnd !== y.currentPeriodEnd
  );
}

export function maxAttempts(ret: BillingReturn): number {
  return ret.kind === "portal" ? MAX_ATTEMPTS_PORTAL : MAX_ATTEMPTS_CHECKOUT;
}

export function isArrived(
  ret: BillingReturn,
  baseline: BillingSnapshot,
  current: BillingSnapshot,
): boolean {
  if (ret.kind === "portal") return hasChanged(baseline, current);
  if (ret.mode === "subscription") {
    const status = current.subscription?.status;
    return status === "active" || status === "trialing";
  }
  return current.checkoutConfirmed;
}

export type PollDecision = "arrived" | "continue" | "timeout";

export function pollDecision(
  ret: BillingReturn,
  baseline: BillingSnapshot,
  current: BillingSnapshot | null,
  attempts: number,
): PollDecision {
  if (current && isArrived(ret, baseline, current)) return "arrived";
  return attempts >= maxAttempts(ret) ? "timeout" : "continue";
}

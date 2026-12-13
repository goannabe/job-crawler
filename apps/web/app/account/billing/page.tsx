import {
  checkoutSessionIdSchema,
  getBillingOverview,
  isLiveSubscriptionStatus,
} from "@ujc/core/services";
import { BillingActions } from "@/components/billing-actions";
import { BillingReturnWatcher } from "@/components/billing-return-watcher";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { parseReturn, toSnapshot } from "@/lib/billing-poll";
import { formatDate, formatMoney } from "@/lib/format";
import { requireUserPage } from "@/lib/session";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim();

const PAYMENT_TONE = { paid: "green", failed: "red", pending: "amber" } as const;

export default async function BillingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const user = await requireUserPage("/account/billing");
  const checkout = one(sp.checkout);
  const sessionParam = checkoutSessionIdSchema.safeParse(one(sp.session_id));
  const sessionId = sessionParam.success ? sessionParam.data : undefined;
  const overview = await getBillingOverview(user.id, sessionId);
  const ret = parseReturn(checkout, one(sp.mode), one(sp.portal), sessionId);
  const sub = overview.subscription;
  const subscribed = Boolean(sub && isLiveSubscriptionStatus(sub.status));

  let statusText = "You are not a supporter yet. Everything on this site is free either way.";
  if (sub && sub.status === "past_due")
    statusText = "Payment failed. Update your card in the portal to stay a supporter.";
  else if (sub && sub.supporter && sub.cancelAtPeriodEnd && (sub.cancelAt ?? sub.currentPeriodEnd))
    statusText = `Cancels on ${formatDate((sub.cancelAt ?? sub.currentPeriodEnd)!)}. You stay a supporter until then.`;
  else if (sub && sub.supporter && sub.currentPeriodEnd)
    statusText = `Supporter until ${formatDate(sub.currentPeriodEnd)}, renewing automatically.`;
  else if (sub && sub.supporter) statusText = "Supporter.";
  else if (sub && sub.status === "canceled")
    statusText = "Your subscription has ended. Thank you for supporting the project.";
  else if (overview.supporter) statusText = "Supporter.";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing"
        description="A demo of Stripe payments in test mode. No real money moves and nothing is locked behind payment."
      />

      <div
        role="note"
        className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
      >
        <p className="font-medium">Stripe test mode</p>
        <p className="mt-1">
          Use the test card <code className="font-semibold">4242 4242 4242 4242</code> with any
          future expiry date and any CVC. Real cards are never charged.
        </p>
      </div>

      {!overview.configured && (
        <div
          role="status"
          className="rounded-xl border border-line bg-surface-muted px-4 py-3 text-sm text-body"
        >
          <p className="font-medium">Payments not configured</p>
          <p className="mt-1">
            Set a test-mode STRIPE_SECRET_KEY (it must start with sk_test_) and restart. See the
            README, section Payments. The rest of the site works without it.
          </p>
        </div>
      )}

      <BillingReturnWatcher ret={ret} baseline={toSnapshot(overview)} />

      {checkout === "cancelled" && (
        <div
          role="status"
          className="rounded-xl border border-line bg-surface-muted px-4 py-3 text-sm text-body"
        >
          Checkout cancelled. You have not been charged.
        </div>
      )}

      <section className="card space-y-4 p-6" aria-labelledby="status-heading">
        <div className="flex items-center gap-2">
          <h2 id="status-heading" className="text-base font-semibold text-fg">
            Your status
          </h2>
          {overview.supporter && <Badge tone="violet">Supporter</Badge>}
          {sub?.status === "past_due" && <Badge tone="red">Payment failed</Badge>}
        </div>
        <p className="text-sm text-body">{statusText}</p>
        <BillingActions
          configured={overview.configured}
          subscribed={subscribed || (ret?.kind === "checkout" && ret.mode === "subscription")}
          canManage={overview.canManage}
        />
      </section>

      <section aria-labelledby="history-heading" className="space-y-3">
        <h2 id="history-heading" className="text-base font-semibold text-fg">
          Payment history
        </h2>
        {overview.payments.length === 0 ? (
          <EmptyState title="No payments yet" />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-muted text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">What</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {overview.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 text-body">{formatDate(p.createdAt)}</td>
                    <td className="px-4 py-3 text-fg">
                      {p.kind === "subscription" ? "Supporter (monthly)" : "Buy me a coffee"}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatMoney(p.amount, p.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={PAYMENT_TONE[p.status as keyof typeof PAYMENT_TONE] ?? "gray"}>
                        {p.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

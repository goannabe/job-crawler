"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api-client";

type Action = "subscription" | "one_off" | "portal";

export function BillingActions({
  configured,
  subscribed,
  canManage,
}: {
  configured: boolean;
  subscribed: boolean;
  canManage: boolean;
}) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(action: Action) {
    setBusy(action);
    setError(null);
    const res =
      action === "portal"
        ? await apiFetch<{ url: string }>("/api/v1/billing/portal", { method: "POST" })
        : await apiFetch<{ url: string }>("/api/v1/billing/checkout", {
            method: "POST",
            body: { mode: action },
          });
    if (res.ok) {
      window.location.assign(res.body.url);
      return;
    }
    setBusy(null);
    setError(
      res.error.status === 401 ? "Your session has expired. Sign in again." : res.error.message,
    );
  }

  const disabled = !configured || busy !== null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {!subscribed && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled}
            onClick={() => go("subscription")}
          >
            {busy === "subscription" ? "Redirecting to Stripe…" : "Become a supporter (£3/month)"}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={disabled}
          onClick={() => go("one_off")}
        >
          {busy === "one_off" ? "Redirecting to Stripe…" : "Buy me a coffee (£3)"}
        </button>
        {canManage && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={disabled}
            onClick={() => go("portal")}
          >
            {busy === "portal" ? "Opening portal…" : "Manage subscription"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

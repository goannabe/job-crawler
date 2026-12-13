"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import {
  POLL_INTERVAL_MS,
  pollDecision,
  toSnapshot,
  type BillingReturn,
  type BillingSnapshot,
  type SnapshotInput,
} from "@/lib/billing-poll";

interface Notice {
  tone: "ok" | "warn";
  text: string;
}

export function BillingReturnWatcher({
  ret,
  baseline,
}: {
  ret: BillingReturn | null;
  baseline: BillingSnapshot;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const baselineRef = useRef(baseline);
  const finishedRef = useRef(false);
  const kind = ret?.kind ?? null;
  const mode = ret?.mode ?? null;
  const sessionId = ret?.sessionId ?? null;

  useEffect(() => {
    if (!kind || finishedRef.current) return;
    const current: BillingReturn = { kind, mode, sessionId };
    const url = sessionId
      ? `/api/v1/me/billing?checkout_session=${encodeURIComponent(sessionId)}`
      : "/api/v1/me/billing";
    const arrivedNotice: Notice | null =
      kind === "checkout" ? { tone: "ok", text: "Thank you! Your payment is confirmed." } : null;
    const timeoutNotice: Notice | null =
      kind === "checkout" ? { tone: "warn", text: "Still processing. Refresh in a minute." } : null;
    const pendingText = kind === "portal" ? "Checking for changes…" : "Confirming your payment…";
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    function finish(next: Notice | null) {
      finishedRef.current = true;
      stopped = true;
      setNotice(next);
      router.replace("/account/billing");
      router.refresh();
    }

    function schedule() {
      if (stopped || timer !== undefined || document.hidden) return;
      timer = setTimeout(tick, POLL_INTERVAL_MS);
    }

    async function tick() {
      timer = undefined;
      if (stopped) return;
      attempts += 1;
      let snapshot: BillingSnapshot | null = null;
      try {
        const res = await apiFetch<SnapshotInput>(url);
        if (res.ok) snapshot = toSnapshot(res.body);
      } catch {
        snapshot = null;
      }
      if (stopped) return;
      const decision = pollDecision(current, baselineRef.current, snapshot, attempts);
      if (decision === "arrived") finish(arrivedNotice);
      else if (decision === "timeout") finish(timeoutNotice);
      else schedule();
    }

    function onVisibility() {
      if (document.hidden) {
        clearTimeout(timer);
        timer = undefined;
      } else schedule();
    }

    const first = pollDecision(current, baselineRef.current, baselineRef.current, 0);
    if (first === "arrived") finish(arrivedNotice);
    else {
      setNotice({ tone: "ok", text: pendingText });
      schedule();
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [kind, mode, sessionId, router]);

  return (
    <div aria-live="polite" role="status" className={notice ? undefined : "sr-only"}>
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.tone === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-200"
          }`}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
}

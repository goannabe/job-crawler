"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { clearJobDetailCache } from "@/lib/job-detail-cache";

export function SourceVisibilityToggle({
  sourceKey,
  initial,
}: {
  sourceKey: string;
  initial: boolean;
}) {
  const router = useRouter();
  const [visible, setVisible] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: boolean) {
    setBusy(true);
    setError(null);
    const res = await apiFetch<{ key: string; publicVisible: boolean }>(
      `/api/v1/sources/${encodeURIComponent(sourceKey)}`,
      { method: "PATCH", body: { publicVisible: next } },
    );
    setBusy(false);
    if (res.ok) {
      setVisible(res.body.publicVisible);
      clearJobDetailCache();
      router.refresh();
    } else {
      setError(
        res.error.status === 429
          ? `Too many requests. Try again in ${res.error.retryAfter ?? "a few"}s.`
          : res.error.message,
      );
    }
  }

  return (
    <div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={visible}
          disabled={busy}
          onChange={(e) => change(e.target.checked)}
          aria-label={`Shown on public site: ${sourceKey}`}
        />
        Shown on public site
      </label>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

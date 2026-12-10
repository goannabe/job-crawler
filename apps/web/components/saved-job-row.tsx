"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "@ujc/core/types";
import { apiFetch } from "@/lib/api-client";

export interface SavedJobRowData {
  id: number;
  clusterId: number | null;
  title: string;
  company: string;
  location: string | null;
  status: SavedJobStatus;
  notes: string | null;
  createdAt: string;
}

export const STATUS_LABEL: Record<SavedJobStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

export function SavedJobRow({ job }: { job: SavedJobRowData }) {
  const router = useRouter();
  const statusId = useId();
  const notesId = useId();
  const [status, setStatus] = useState(job.status);
  const [notes, setNotes] = useState(job.notes ?? "");
  const [savedNotes, setSavedNotes] = useState(job.notes ?? "");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function patch(body: { status?: SavedJobStatus; notes?: string }) {
    setBusy(true);
    setMessage(null);
    const res = await apiFetch<unknown>(`/api/v1/me/saved-jobs/${job.id}`, {
      method: "PATCH",
      body,
    });
    setBusy(false);
    if (res.ok) {
      setMessage({ tone: "ok", text: "Saved." });
      return true;
    }
    setMessage({
      tone: "error",
      text:
        res.error.status === 401 ? "Your session has expired. Sign in again." : res.error.message,
    });
    return false;
  }

  async function remove() {
    setBusy(true);
    const res = await apiFetch<null>(`/api/v1/me/saved-jobs/${job.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok || res.error.status === 404) router.refresh();
    else setMessage({ tone: "error", text: res.error.message });
  }

  return (
    <li className="card space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900">
            {job.clusterId !== null ? (
              <Link href={`/jobs/${job.clusterId}`} className="hover:text-brand-700">
                {job.title}
              </Link>
            ) : (
              job.title
            )}
          </h2>
          <p className="mt-0.5 text-sm text-gray-700">
            {job.company}
            {job.location && <span className="text-gray-500"> · {job.location}</span>}
          </p>
          {job.clusterId === null && (
            <p className="mt-1 text-xs text-amber-800">
              This posting is no longer listed. Your saved copy is kept.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className="btn btn-secondary px-3 py-1 text-xs"
          aria-label={`Remove ${job.title} from saved jobs`}
        >
          Remove
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div>
          <label htmlFor={statusId} className="block text-sm font-medium text-gray-700">
            Status
          </label>
          <select
            id={statusId}
            className="input mt-1 pr-8"
            value={status}
            disabled={busy}
            onChange={async (e) => {
              const next = e.target.value as SavedJobStatus;
              const previous = status;
              setStatus(next);
              if (!(await patch({ status: next }))) setStatus(previous);
            }}
          >
            {SAVED_JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={notesId} className="block text-sm font-medium text-gray-700">
            Notes
          </label>
          <textarea
            id={notesId}
            className="input mt-1 min-h-20"
            maxLength={2000}
            value={notes}
            disabled={busy}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={async () => {
              if (notes === savedNotes) return;
              if (await patch({ notes })) setSavedNotes(notes);
            }}
          />
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`min-h-4 text-xs ${message?.tone === "error" ? "text-red-600" : "text-gray-500"}`}
      >
        {message?.text ?? `Saved ${new Date(job.createdAt).toLocaleDateString("en-GB")}`}
      </p>
    </li>
  );
}

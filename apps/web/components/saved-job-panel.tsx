"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "@ujc/core/types";
import { SAVED_JOB_LIMITS } from "@ujc/core/job-input";
import { apiFetch } from "@/lib/api-client";
import {
  buildDetailsPatch,
  detailsFromJob,
  hasChanges,
  isEditableOrigin,
  originLabel,
  safeLinkHref,
  type DetailsDraft,
  type DetailsErrors,
} from "@/lib/job-form";
import { STATUS_LABEL, type BoardJob } from "@/lib/tracker-board";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SavedJobPanel({
  job,
  moveError,
  onClose,
  onMove,
  onServerJob,
  onDeleted,
  onSaveStart,
}: {
  job: BoardJob;
  moveError: string | null;
  onClose: () => void;
  onMove: (id: number, status: SavedJobStatus) => void;
  onServerJob: (job: BoardJob) => void;
  onDeleted: (id: number) => void;
  onSaveStart: () => void;
}) {
  const titleId = useId();
  const statusId = useId();
  const fieldId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [edits, setEdits] = useState<Partial<DetailsDraft>>({});
  const [errors, setErrors] = useState<DetailsErrors>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const draftRef = useRef({ job, edits });
  const saving = useRef<Promise<boolean> | null>(null);
  const closeHandler = useRef<() => void>(() => {});

  const editable = isEditableOrigin(job.origin);
  const draft: DetailsDraft = { ...detailsFromJob(job), ...edits };
  const pending = buildDetailsPatch(job, draft);
  const dirty = hasChanges(pending);

  useEffect(() => {
    draftRef.current = { job, edits };
  });

  function edit<K extends keyof DetailsDraft>(key: K, value: DetailsDraft[K]) {
    setEdits((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  function saveChanges(): Promise<boolean> {
    if (saving.current) return saving.current;
    const { job: current, edits: pendingEdits } = draftRef.current;
    const built = buildDetailsPatch(current, { ...detailsFromJob(current), ...pendingEdits });
    if (!built.ok) {
      setErrors(built.errors);
      const first = [
        "appliedAt",
        "title",
        "company",
        "location",
        "url",
        "salaryText",
        "notes",
      ].find((k) => built.errors[k as keyof DetailsErrors]);
      if (first) panelRef.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      setSaveFailed(true);
      setMessage({ tone: "error", text: "Fix the highlighted fields to save." });
      return Promise.resolve(false);
    }
    if (Object.keys(built.patch).length === 0) return Promise.resolve(true);
    const run = (async () => {
      setBusy(true);
      setMessage(null);
      setSaveFailed(false);
      setErrors({});
      onSaveStart();
      const res = await apiFetch<BoardJob>(`/api/v1/me/saved-jobs/${current.id}`, {
        method: "PATCH",
        body: built.patch,
      });
      setBusy(false);
      if (res.ok) {
        draftRef.current = { job: res.body, edits: {} };
        setEdits({});
        onServerJob(res.body);
        setMessage({ tone: "ok", text: "Changes saved." });
        return true;
      }
      setSaveFailed(true);
      setMessage({
        tone: "error",
        text:
          res.error.status === 401
            ? "Your session has expired. Sign in again."
            : `Could not save your changes: ${res.error.message}`,
      });
      return false;
    })().finally(() => {
      saving.current = null;
    });
    saving.current = run;
    return run;
  }

  async function requestClose() {
    if (await saveChanges()) onClose();
  }

  async function remove() {
    setBusy(true);
    setMessage(null);
    const res = await apiFetch<null>(`/api/v1/me/saved-jobs/${job.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok || res.error.status === 404) {
      onDeleted(job.id);
      return;
    }
    setConfirming(false);
    setMessage({ tone: "error", text: res.error.message });
  }

  useEffect(() => {
    closeHandler.current = () => void requestClose();
  });

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeHandler.current();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (nodes.length === 0) {
        e.preventDefault();
        return;
      }
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      const activeEl = document.activeElement;
      const inside = activeEl instanceof Node && panel.contains(activeEl);
      if (e.shiftKey && (!inside || activeEl === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || activeEl === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const shown = message?.text ?? null;
  const tone = message?.tone ?? "ok";
  const linkHref = job.clusterId === null ? safeLinkHref(job.url) : null;
  const marker = originLabel(job.origin);

  function textField(
    key: "title" | "company" | "location" | "url" | "salaryText",
    label: string,
    max: number,
    inputMode?: "url",
  ) {
    const id = `${fieldId}-${key}`;
    return (
      <div>
        <label htmlFor={id} className="block text-sm font-medium text-body">
          {label}
        </label>
        <input
          id={id}
          data-field={key}
          type="text"
          inputMode={inputMode}
          autoCapitalize={key === "url" ? "none" : undefined}
          spellCheck={key === "url" ? false : undefined}
          className="input mt-1"
          maxLength={max}
          value={draft[key]}
          disabled={busy}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? `${id}-error` : undefined}
          onChange={(e) => edit(key, e.target.value)}
        />
        {errors[key] && (
          <p id={`${id}-error`} className="mt-1 text-xs text-danger">
            {errors[key]}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="drawer-backdrop absolute inset-0 bg-backdrop"
        onClick={() => closeHandler.current()}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="drawer-panel relative flex h-full w-full flex-col bg-surface shadow-xl sm:max-w-md"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-fg">
              {job.title}
            </h2>
            <p className="mt-0.5 text-sm text-body">
              {job.company}
              {job.location && <span className="text-muted"> · {job.location}</span>}
            </p>
            {marker && <p className="mt-1 text-xs text-muted">{marker}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={() => closeHandler.current()}
            className="btn btn-secondary px-3 py-1 text-xs"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {job.clusterId !== null ? (
            <Link
              href={`/jobs/${job.clusterId}`}
              className="inline-block text-sm font-medium text-brand-link underline"
            >
              View original job
            </Link>
          ) : linkHref ? (
            <a
              href={linkHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-sm font-medium text-brand-link underline"
            >
              Open the job posting
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : job.origin === "crawled" ? (
            <p className="text-sm text-warn">
              This posting is no longer listed. Your saved copy is kept.
            </p>
          ) : null}

          <div>
            <label htmlFor={statusId} className="block text-sm font-medium text-body">
              Status
            </label>
            <select
              id={statusId}
              className="input mt-1 pr-8"
              value={job.status}
              onChange={(e) => onMove(job.id, e.target.value as SavedJobStatus)}
            >
              {SAVED_JOB_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            {moveError && (
              <p role="alert" className="mt-1 text-xs text-danger">
                {moveError}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={`${fieldId}-appliedAt`} className="block text-sm font-medium text-body">
              Date applied
            </label>
            <input
              id={`${fieldId}-appliedAt`}
              data-field="appliedAt"
              type="date"
              className="input mt-1"
              value={draft.appliedAt}
              disabled={busy}
              aria-invalid={errors.appliedAt ? true : undefined}
              aria-describedby={errors.appliedAt ? `${fieldId}-appliedAt-error` : undefined}
              onChange={(e) => edit("appliedAt", e.target.value)}
            />
            {errors.appliedAt && (
              <p id={`${fieldId}-appliedAt-error`} className="mt-1 text-xs text-danger">
                {errors.appliedAt}
              </p>
            )}
          </div>

          {editable ? (
            <>
              {textField("title", "Job title", SAVED_JOB_LIMITS.title)}
              {textField("company", "Company", SAVED_JOB_LIMITS.company)}
              {textField("location", "Location", SAVED_JOB_LIMITS.location)}
              {textField("url", "Link to the posting", SAVED_JOB_LIMITS.url, "url")}
              {textField("salaryText", "Salary", SAVED_JOB_LIMITS.salaryText)}
            </>
          ) : (
            job.salaryText && (
              <div>
                <p className="text-sm font-medium text-body">Salary</p>
                <p className="mt-1 text-sm text-fg">{job.salaryText}</p>
              </div>
            )
          )}

          <div>
            <label htmlFor={`${fieldId}-notes`} className="block text-sm font-medium text-body">
              Notes
            </label>
            <textarea
              id={`${fieldId}-notes`}
              data-field="notes"
              className="input mt-1 min-h-40"
              maxLength={SAVED_JOB_LIMITS.notes}
              value={draft.notes}
              disabled={busy}
              aria-invalid={errors.notes ? true : undefined}
              onChange={(e) => edit("notes", e.target.value)}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <p
                role="status"
                aria-live="polite"
                className={`min-h-4 text-xs ${tone === "error" ? "text-danger" : "text-muted"}`}
              >
                {shown ?? `Saved ${new Date(job.createdAt).toLocaleDateString("en-GB")}`}
              </p>
              {saveFailed && (
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1 text-xs"
                  disabled={busy}
                  onClick={onClose}
                >
                  Discard changes and close
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary px-3 py-1 text-xs"
                disabled={busy || !dirty}
                onClick={() => void saveChanges()}
              >
                Save changes
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-line px-5 py-4">
          {confirming ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-body">Remove this job from your tracker?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1 text-xs"
                  disabled={busy}
                  onClick={() => setConfirming(false)}
                >
                  Keep
                </button>
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1 text-xs text-danger"
                  disabled={busy}
                  onClick={remove}
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => setConfirming(true)}
              aria-label={`Remove ${job.title} from your tracker`}
            >
              Remove from tracker
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

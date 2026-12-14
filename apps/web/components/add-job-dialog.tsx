"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SAVED_JOB_LIMITS } from "@ujc/core/job-input";
import { SAVED_JOB_STATUSES, type SavedJobStatus, type UserSavedJobOrigin } from "@ujc/core/types";
import { apiFetch } from "@/lib/api-client";
import { nextTrapIndex } from "@/lib/focus-trap";
import {
  emptyJobForm,
  firstErrorField,
  formFromPreview,
  isJobFormDirty,
  previewFailureMessage,
  validateImportUrl,
  validateJobForm,
  type JobFormErrors,
  type JobFormValues,
  type PreviewJob,
} from "@/lib/job-form";
import { STATUS_LABEL, type BoardJob } from "@/lib/tracker-board";

type PreviewResponse = { ok: true; job: PreviewJob } | { ok: false; reason: string };

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function Field({
  id,
  label,
  error,
  hint,
  required,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-body">
        {label}
        {required && (
          <span aria-hidden="true" className="text-danger">
            {" "}
            *
          </span>
        )}
      </label>
      <div className="mt-1">{children}</div>
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function AddJobDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (job: BoardJob) => void;
}) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const closeHandler = useRef<() => void>(() => {});
  const alive = useRef(true);
  const [step, setStep] = useState<"url" | "form">("url");
  const [importUrl, setImportUrl] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [values, setValues] = useState<JobFormValues>(emptyJobForm());
  const [origin, setOrigin] = useState<UserSavedJobOrigin>("manual");
  const [notice, setNotice] = useState<string | null>(null);
  const [snippet, setSnippet] = useState<string | null>(null);
  const [errors, setErrors] = useState<JobFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [initial, setInitial] = useState<JobFormValues>(emptyJobForm());
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const busy = importing || saving;

  useEffect(() => {
    closeHandler.current = () => {
      if (busy) return;
      if (step === "form" && confirmingDiscard) {
        setConfirmingDiscard(false);
        return;
      }
      if (step === "form" && isJobFormDirty(initial, values)) {
        setConfirmingDiscard(true);
        return;
      }
      onClose();
    };
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeHandler.current();
        return;
      }
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const nodes = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = document.activeElement;
      const index = active instanceof HTMLElement ? nodes.indexOf(active) : -1;
      const target = nextTrapIndex(nodes.length, index, e.shiftKey);
      if (target !== null) {
        e.preventDefault();
        nodes[target]?.focus();
      } else if (nodes.length === 0) {
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const target =
      step === "url"
        ? urlRef.current
        : dialog.querySelector<HTMLElement>(`[data-first-field="true"]`);
    target?.focus();
  }, [step]);

  function startManual(url: string, message: string | null) {
    setValues(emptyJobForm(url));
    setInitial(emptyJobForm(url));
    setConfirmingDiscard(false);
    setOrigin("manual");
    setSnippet(null);
    setNotice(message);
    setErrors({});
    setSubmitError(null);
    setStep("form");
  }

  async function runImport(e: FormEvent) {
    e.preventDefault();
    if (importing) return;
    const checked = validateImportUrl(importUrl);
    if (!checked.ok) {
      setImportError(checked.message);
      urlRef.current?.focus();
      return;
    }
    setImportError(null);
    setImporting(true);
    const res = await apiFetch<PreviewResponse>("/api/v1/me/saved-jobs/import-preview", {
      method: "POST",
      body: { url: checked.url },
    });
    if (!alive.current) return;
    setImporting(false);
    if (!res.ok) {
      if (res.error.status === 401) {
        setImportError("Your session has expired. Sign in again.");
        return;
      }
      startManual(
        checked.url,
        res.error.status === 429
          ? "You have imported a lot of links, so enter the details below."
          : "We couldn't read that link right now, so enter the details below.",
      );
      return;
    }
    if (res.body.ok) {
      const prefilled = formFromPreview(res.body.job);
      setValues(prefilled);
      setInitial(prefilled);
      setConfirmingDiscard(false);
      setOrigin("imported");
      setSnippet(res.body.job.descriptionSnippet);
      setNotice("Filled in from the link. Check the details, then add it to your board.");
      setErrors({});
      setSubmitError(null);
      setStep("form");
      return;
    }
    startManual(checked.url, previewFailureMessage(res.body.reason));
  }

  function set<K extends keyof JobFormValues>(key: K, value: JobFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const checked = validateJobForm(values, origin);
    if (!checked.ok) {
      setErrors(checked.errors);
      const first = firstErrorField(checked.errors);
      if (first) dialogRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setSaving(true);
    setSubmitError(null);
    const res = await apiFetch<BoardJob>("/api/v1/me/saved-jobs/manual", {
      method: "POST",
      body: checked.payload,
    });
    if (!alive.current) return;
    setSaving(false);
    if (res.ok) {
      onCreated(res.body);
      return;
    }
    setSubmitError(
      res.error.status === 401
        ? "Your session has expired. Sign in again."
        : res.error.status === 429
          ? "Too many requests. Wait a minute and try again."
          : res.error.message,
    );
  }

  const describedBy = (id: string, error?: string, hint?: boolean) =>
    error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const f = (key: keyof JobFormValues) => `${uid}-${key}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="drawer-backdrop absolute inset-0 bg-backdrop"
        onClick={() => {
          if (step === "url") closeHandler.current();
        }}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-fg">
            {step === "url" ? "Add a job" : "Job details"}
          </h2>
          <button
            type="button"
            className="btn btn-secondary px-3 py-1 text-xs"
            disabled={busy}
            onClick={() => closeHandler.current()}
          >
            Close
          </button>
        </div>

        {step === "url" ? (
          <form onSubmit={runImport} noValidate className="space-y-4 overflow-y-auto px-5 py-4">
            <Field
              id={`${uid}-link`}
              label="Link to the job posting"
              error={importError ?? undefined}
              hint="Greenhouse and Lever links work best, and many company career pages do too. LinkedIn and Indeed links can't be read."
            >
              <input
                ref={urlRef}
                id={`${uid}-link`}
                name="importUrl"
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className="input"
                placeholder="https://"
                value={importUrl}
                maxLength={SAVED_JOB_LIMITS.url}
                disabled={importing}
                aria-invalid={importError ? true : undefined}
                aria-describedby={describedBy(`${uid}-link`, importError ?? undefined, true)}
                onChange={(e) => {
                  setImportUrl(e.target.value);
                  setImportError(null);
                }}
              />
            </Field>
            <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted">
              {importing ? "Reading the job posting…" : ""}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                className="text-sm font-medium text-brand-link underline disabled:opacity-60"
                disabled={importing}
                onClick={() => startManual(importUrl.trim(), null)}
              >
                Enter details manually
              </button>
              <button type="submit" className="btn btn-primary" disabled={importing}>
                {importing ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {notice && (
                <p
                  role="status"
                  className="rounded-lg border border-line bg-surface-muted px-3 py-2 text-sm text-body"
                >
                  {notice}
                </p>
              )}
              <Field id={f("title")} label="Job title" required error={errors.title}>
                <input
                  id={f("title")}
                  name="title"
                  data-first-field="true"
                  className="input"
                  value={values.title}
                  maxLength={SAVED_JOB_LIMITS.title}
                  aria-required="true"
                  aria-invalid={errors.title ? true : undefined}
                  aria-describedby={describedBy(f("title"), errors.title)}
                  onChange={(e) => set("title", e.target.value)}
                />
              </Field>
              <Field id={f("company")} label="Company" required error={errors.company}>
                <input
                  id={f("company")}
                  name="company"
                  className="input"
                  value={values.company}
                  maxLength={SAVED_JOB_LIMITS.company}
                  aria-required="true"
                  aria-invalid={errors.company ? true : undefined}
                  aria-describedby={describedBy(f("company"), errors.company)}
                  onChange={(e) => set("company", e.target.value)}
                />
              </Field>
              <Field id={f("location")} label="Location" error={errors.location}>
                <input
                  id={f("location")}
                  name="location"
                  className="input"
                  value={values.location}
                  maxLength={SAVED_JOB_LIMITS.location}
                  aria-invalid={errors.location ? true : undefined}
                  aria-describedby={describedBy(f("location"), errors.location)}
                  onChange={(e) => set("location", e.target.value)}
                />
              </Field>
              <Field id={f("url")} label="Link to the posting" error={errors.url}>
                <input
                  id={f("url")}
                  name="url"
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="input"
                  placeholder="https://"
                  value={values.url}
                  maxLength={SAVED_JOB_LIMITS.url}
                  aria-invalid={errors.url ? true : undefined}
                  aria-describedby={describedBy(f("url"), errors.url)}
                  onChange={(e) => set("url", e.target.value)}
                />
              </Field>
              <Field id={f("salaryText")} label="Salary" error={errors.salaryText}>
                <input
                  id={f("salaryText")}
                  name="salaryText"
                  className="input"
                  placeholder="For example £50,000 a year"
                  value={values.salaryText}
                  maxLength={SAVED_JOB_LIMITS.salaryText}
                  aria-invalid={errors.salaryText ? true : undefined}
                  aria-describedby={describedBy(f("salaryText"), errors.salaryText)}
                  onChange={(e) => set("salaryText", e.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id={f("status")} label="Start in column" error={errors.status}>
                  <select
                    id={f("status")}
                    name="status"
                    className="input pr-8"
                    value={values.status}
                    onChange={(e) => set("status", e.target.value as SavedJobStatus)}
                  >
                    {SAVED_JOB_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  id={f("appliedAt")}
                  label="Date applied"
                  error={errors.appliedAt}
                  hint={values.status === "applied" ? "Leave empty to use today." : undefined}
                >
                  <input
                    id={f("appliedAt")}
                    name="appliedAt"
                    type="date"
                    className="input"
                    value={values.appliedAt}
                    aria-invalid={errors.appliedAt ? true : undefined}
                    aria-describedby={describedBy(
                      f("appliedAt"),
                      errors.appliedAt,
                      values.status === "applied",
                    )}
                    onChange={(e) => set("appliedAt", e.target.value)}
                  />
                </Field>
              </div>
              <Field id={f("notes")} label="Notes" error={errors.notes}>
                <textarea
                  id={f("notes")}
                  name="notes"
                  className="input min-h-24"
                  value={values.notes}
                  maxLength={SAVED_JOB_LIMITS.notes}
                  aria-invalid={errors.notes ? true : undefined}
                  aria-describedby={describedBy(f("notes"), errors.notes)}
                  onChange={(e) => set("notes", e.target.value)}
                />
              </Field>
              {snippet && (
                <details className="rounded-lg border border-line px-3 py-2 text-sm text-body">
                  <summary className="cursor-pointer font-medium text-fg">From the posting</summary>
                  <p className="mt-2 whitespace-pre-line">{snippet}</p>
                </details>
              )}
            </div>
            <div className="space-y-2 border-t border-line px-5 py-4">
              {submitError && (
                <p role="alert" className="text-sm text-danger">
                  {submitError}
                </p>
              )}
              {confirmingDiscard ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="alert" className="text-sm text-body">
                    Discard this job?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      autoFocus
                      onClick={() => setConfirmingDiscard(false)}
                    >
                      Keep editing
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary text-danger"
                      onClick={onClose}
                    >
                      Discard
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={saving}
                    onClick={() => {
                      setImportError(null);
                      setStep("url");
                    }}
                  >
                    Back
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? "Adding…" : "Add to board"}
                  </button>
                </div>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

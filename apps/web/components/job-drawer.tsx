"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { EmploymentType, RemoteType, SalaryPeriod, SourceType } from "@ujc/core/types";
import { ListingGroups } from "@/components/listing-groups";
import { SaveButton } from "@/components/save-button";
import { Badge } from "@/components/ui";
import { EMPLOYMENT_LABEL, formatSalary, REMOTE_LABEL, timeAgo } from "@/lib/format";
import { jobDetailCache } from "@/lib/job-detail-cache";

interface JobListingJson {
  id: number;
  title: string;
  company: string;
  locationRaw: string | null;
  city: string | null;
  region: string | null;
  remote: RemoteType;
  employmentType: EmploymentType;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryPeriod: SalaryPeriod | null;
  salaryCurrency: string | null;
  salaryRaw: string | null;
  description: string | null;
  category: string | null;
  url: string;
  postedAt: string | null;
  lastSeenAt: string;
  sourceName: string;
  sourceType: SourceType;
  hidden: boolean;
}

interface JobDetailJson {
  clusterId: number;
  dedupeKey: string;
  jobs: JobListingJson[];
}

type State =
  | { status: "loading" }
  | { status: "ready"; job: JobDetailJson }
  | { status: "not_found" }
  | { status: "error"; message: string };

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function initialState(jobId: number): State {
  const cached = jobDetailCache.get<JobDetailJson>(jobId);
  return cached ? { status: "ready", job: cached } : { status: "loading" };
}

export function JobDrawer({ jobId, onClose }: { jobId: number; onClose: () => void }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [state, setState] = useState<State>(() => initialState(jobId));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (jobDetailCache.has(jobId)) return;
    const controller = new AbortController();
    fetch(`/api/v1/jobs/${jobId}`, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 404) return setState({ status: "not_found" });
        if (res.status === 429)
          return setState({
            status: "error",
            message: "Too many requests. Try again in a moment.",
          });
        if (!res.ok)
          return setState({ status: "error", message: `Could not load this job (${res.status}).` });
        const job = (await res.json()) as JobDetailJson;
        jobDetailCache.set(jobId, job);
        setState({ status: "ready", job });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState({ status: "error", message: "Could not reach the API." });
      });
    return () => controller.abort();
  }, [jobId, attempt]);

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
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

  const main = state.status === "ready" ? state.job.jobs[0]! : null;
  const heading = main
    ? main.title
    : state.status === "not_found"
      ? "Job not found"
      : state.status === "error"
        ? "Something went wrong"
        : "Loading job…";

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="drawer-backdrop absolute inset-0 bg-gray-900/40"
        onClick={() => onClose()}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="drawer-panel relative flex h-full w-full flex-col bg-white shadow-xl sm:max-w-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-gray-900">
            {heading}
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            {state.status === "ready" && main && (
              <SaveButton clusterId={jobId} title={main.title} />
            )}
            <Link
              href={`/jobs/${jobId}`}
              className="text-xs font-medium text-gray-500 underline hover:text-gray-900"
            >
              Open full page
            </Link>
            <button
              ref={closeRef}
              type="button"
              onClick={() => onClose()}
              aria-label="Close job details"
              className="btn btn-secondary px-2.5 focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {state.status === "loading" && (
            <div className="space-y-3" role="status" aria-live="polite">
              <div className="h-4 w-1/2 animate-pulse rounded bg-gray-100" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-gray-100" />
              <div className="h-32 animate-pulse rounded bg-gray-100" />
            </div>
          )}

          {state.status === "not_found" && (
            <p className="text-sm text-gray-600">
              This job is no longer available. It may have expired or been removed.
            </p>
          )}

          {state.status === "error" && (
            <div className="space-y-3" role="alert">
              <p className="text-sm text-red-600">{state.message}</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setState({ status: "loading" });
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            </div>
          )}

          {state.status === "ready" && main && <JobBody job={state.job} main={main} />}
        </div>
      </div>
    </div>
  );
}

function JobBody({ job, main }: { job: JobDetailJson; main: JobListingJson }) {
  const salary = formatSalary(
    main.salaryMin,
    main.salaryMax,
    main.salaryPeriod,
    main.salaryCurrency,
  );
  const place =
    [main.city, main.region && main.region !== main.city ? main.region : null]
      .filter(Boolean)
      .join(", ") || main.locationRaw;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-gray-700">
          {main.company}
          {place && <span className="text-gray-500"> · {place}</span>}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {salary && <Badge tone="green">{salary}</Badge>}
          {REMOTE_LABEL[main.remote] && <Badge>{REMOTE_LABEL[main.remote]}</Badge>}
          {EMPLOYMENT_LABEL[main.employmentType] && (
            <Badge>{EMPLOYMENT_LABEL[main.employmentType]}</Badge>
          )}
          {main.category && <Badge>{main.category}</Badge>}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Posted {timeAgo(main.postedAt)} · last seen {timeAgo(main.lastSeenAt)}
        </p>
        {main.salaryRaw && (
          <p className="mt-1 text-xs text-gray-500">Salary as listed: {main.salaryRaw}</p>
        )}
      </div>

      <ListingGroups listings={job.jobs} />

      {main.description && (
        <section>
          <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
            Description
          </h3>
          <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-800">
            {main.description}
          </div>
          <p className="mt-4 text-xs text-gray-400">
            Description may be a summary provided by the source. See the original listing for full
            details.
          </p>
        </section>
      )}
    </div>
  );
}

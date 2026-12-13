"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import type { EmploymentType, RemoteType, SourceType } from "@ujc/core/types";
import { JobDrawer } from "@/components/job-drawer";
import { SaveButton } from "@/components/save-button";
import { Badge, SourceBadge } from "@/components/ui";
import { summariseSources } from "@/lib/source-summary";
import { buildListHref, resolveJob } from "@/lib/job-list-url";
import { EMPLOYMENT_LABEL, REMOTE_LABEL } from "@/lib/format";

export interface JobCardData {
  clusterId: number;
  title: string;
  company: string;
  place: string | null;
  salary: string | null;
  remote: RemoteType;
  employmentType: EmploymentType;
  snippet: string | null;
  postedAgo: string;
  listingCount: number;
  sources: { type: SourceType; name: string; count: number; hidden: boolean }[];
}

export function JobList({ jobs }: { jobs: JobCardData[] }) {
  const searchParams = useSearchParams();
  const jobId = resolveJob(searchParams.get("job"));
  const triggerRef = useRef<HTMLElement | null>(null);
  const pushedRef = useRef(false);
  const previousJobRef = useRef<number | null>(jobId);

  const open = useCallback((id: number, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    pushedRef.current = true;
    const url = buildListHref(
      window.location.pathname,
      new URLSearchParams(window.location.search),
      { job: id },
    );
    window.history.pushState(null, "", url);
  }, []);

  const close = useCallback(() => {
    if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
      return;
    }
    const url = buildListHref(
      window.location.pathname,
      new URLSearchParams(window.location.search),
      { job: null },
    );
    window.history.replaceState(null, "", url);
  }, []);

  useEffect(() => {
    if (previousJobRef.current !== null && jobId === null) {
      pushedRef.current = false;
      const trigger = triggerRef.current;
      if (trigger?.isConnected) trigger.focus();
    }
    previousJobRef.current = jobId;
  }, [jobId]);

  return (
    <>
      <ul className="space-y-3">
        {jobs.map((job) => (
          <JobCard key={job.clusterId} job={job} onOpen={open} />
        ))}
      </ul>
      {jobId !== null && <JobDrawer key={jobId} jobId={jobId} onClose={close} />}
    </>
  );
}

function JobCard({
  job,
  onOpen,
}: {
  job: JobCardData;
  onOpen: (id: number, trigger: HTMLElement) => void;
}) {
  const summary = summariseSources(job.sources, job.listingCount);
  const hiddenCount = job.sources.filter((s) => s.hidden).length;
  return (
    <li className="card relative p-5 transition hover:border-gray-300 hover:shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(e) => onOpen(job.clusterId, e.currentTarget)}
            className="cursor-pointer text-left text-base font-semibold text-gray-900 hover:text-brand-700 focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand-600 focus-visible:after:ring-offset-2"
          >
            {job.title}
          </button>
          <p className="mt-0.5 text-sm text-gray-700">
            {job.company}
            {job.place && <span className="text-gray-500"> · {job.place}</span>}
          </p>
        </div>
        {job.salary && <p className="shrink-0 text-sm font-semibold text-gray-900">{job.salary}</p>}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {REMOTE_LABEL[job.remote] && (
          <Badge tone={job.remote === "remote" ? "green" : "gray"}>
            {REMOTE_LABEL[job.remote]}
          </Badge>
        )}
        {EMPLOYMENT_LABEL[job.employmentType] && (
          <Badge>{EMPLOYMENT_LABEL[job.employmentType]}</Badge>
        )}
      </div>

      {job.snippet && <p className="mt-3 line-clamp-2 text-sm text-gray-600">{job.snippet}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-gray-100 pt-3 text-xs text-gray-500">
        <span>{job.postedAgo}</span>
        {hiddenCount > 0 && (
          <Badge
            tone="amber"
            title="Only admins see this: the source is hidden from the public site"
          >
            {hiddenCount === job.sources.length
              ? "Hidden from public"
              : "Some listings hidden from public"}
          </Badge>
        )}
        <span className="flex flex-wrap items-center gap-1.5">
          {summary.badges.map((b) => (
            <SourceBadge key={b.type} type={b.type} />
          ))}
          {summary.more > 0 && <span className="font-medium text-gray-600">+{summary.more}</span>}
          <span>{summary.label}</span>
        </span>
        <span className="ml-auto">
          <SaveButton clusterId={job.clusterId} title={job.title} />
        </span>
      </div>
    </li>
  );
}

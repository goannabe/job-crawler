import Link from "next/link";
import {
  EMPLOYMENT_TYPES,
  REMOTE_TYPES,
  SOURCE_TYPES,
  type EmploymentType,
  type RemoteType,
  type SourceType,
} from "@ujc/core";
import { getStats, searchJobs, type JobSearchParams } from "@ujc/core/queries";
import { EmptyState, SourceBadge, Badge } from "@/components/ui";
import { EMPLOYMENT_LABEL, formatSalary, REMOTE_LABEL, SOURCE_LABEL, timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const pick = <T extends string>(v: string | undefined, allowed: readonly T[]) =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
const int = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

function parseParams(sp: SP): JobSearchParams {
  return {
    q: one(sp.q),
    location: one(sp.location),
    remote: pick<RemoteType>(one(sp.remote), REMOTE_TYPES),
    employmentType: pick<EmploymentType>(one(sp.type), EMPLOYMENT_TYPES),
    sourceType: pick<SourceType>(one(sp.source), SOURCE_TYPES),
    minSalary: int(one(sp.minSalary)),
    postedWithinDays: int(one(sp.posted)),
    sort: one(sp.sort) === "salary" ? "salary" : "newest",
    page: int(one(sp.page)) ?? 1,
    pageSize: 20,
  };
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const params = parseParams(sp);
  const [{ results, total }, stats] = await Promise.all([searchJobs(params), getStats()]);
  const pages = Math.max(1, Math.ceil(total / (params.pageSize ?? 20)));

  const pageHref = (page: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp))
      if (typeof v === "string" && v && k !== "page") qs.set(k, v);
    if (page > 1) qs.set("page", String(page));
    return `/?${qs}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Jobs in the UK</h1>
        <p className="mt-1 text-sm text-gray-600">
          {stats.clusters.toLocaleString()} unique postings from {stats.jobs.toLocaleString()}{" "}
          listings across {stats.sources} sources
          {stats.duplicates > 0 && (
            <>
              {" "}
              ·{" "}
              <span className="font-medium text-brand-700">
                {stats.duplicates.toLocaleString()} duplicates merged
              </span>
            </>
          )}
        </p>
      </div>

      <Filters sp={sp} />

      {stats.jobs === 0 ? (
        <EmptyState title="No jobs yet">
          Go to{" "}
          <Link href="/sources" className="font-medium text-brand-700 underline">
            Sources
          </Link>{" "}
          and press <em>Crawl now</em> on a source (Greenhouse and Lever work without API keys).
        </EmptyState>
      ) : results.length === 0 ? (
        <EmptyState title="No jobs match these filters">
          <Link href="/" className="font-medium text-brand-700 underline">
            Clear filters
          </Link>
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-gray-600">
            {total.toLocaleString()} result{total === 1 ? "" : "s"}
            {pages > 1 && ` · page ${params.page} of ${pages}`}
          </p>
          <ul className="space-y-3">
            {results.map((job) => {
              const salary = formatSalary(
                job.salaryMin,
                job.salaryMax,
                job.salaryPeriod,
                job.salaryCurrency,
              );
              const place = job.city ?? job.region ?? job.locationRaw;
              return (
                <li
                  key={job.clusterId}
                  className="card p-5 transition hover:border-gray-300 hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <Link
                        href={`/jobs/${job.clusterId}`}
                        className="text-base font-semibold text-gray-900 hover:text-brand-700"
                      >
                        {job.title}
                      </Link>
                      <p className="mt-0.5 text-sm text-gray-700">
                        {job.company}
                        {place && <span className="text-gray-500"> · {place}</span>}
                      </p>
                    </div>
                    {salary && (
                      <p className="shrink-0 text-sm font-semibold text-gray-900">{salary}</p>
                    )}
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

                  {job.snippet && (
                    <p className="mt-3 line-clamp-2 text-sm text-gray-600">{job.snippet}</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-gray-100 pt-3 text-xs text-gray-500">
                    <span>{timeAgo(job.postedAt)}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {job.listings.length > 1
                        ? `Found on ${job.listings.length} sources:`
                        : "Source:"}
                      {job.listings.map((l) => (
                        <a
                          key={l.jobId}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:opacity-80"
                          title={`Open on ${l.sourceName}`}
                        >
                          <SourceBadge type={l.sourceType}>{l.sourceName}</SourceBadge>
                        </a>
                      ))}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          {pages > 1 && (
            <nav className="flex items-center justify-between pt-2">
              {params.page! > 1 ? (
                <Link href={pageHref(params.page! - 1)} className="btn btn-secondary">
                  ← Previous
                </Link>
              ) : (
                <span />
              )}
              {params.page! < pages ? (
                <Link href={pageHref(params.page! + 1)} className="btn btn-secondary">
                  Next →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function Filters({ sp }: { sp: SP }) {
  const v = (k: string) => one(sp[k]) ?? "";
  const select = "input pr-8";
  return (
    <form method="GET" action="/" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <input
        name="q"
        defaultValue={v("q")}
        placeholder="Job title, company or keyword"
        className="input lg:col-span-2"
      />
      <input
        name="location"
        defaultValue={v("location")}
        placeholder="City or region (e.g. Manchester)"
        className="input"
      />
      <select name="remote" defaultValue={v("remote")} className={select} aria-label="Work mode">
        <option value="">Any work mode</option>
        {REMOTE_TYPES.filter((r) => r !== "unknown").map((r) => (
          <option key={r} value={r}>
            {REMOTE_LABEL[r]}
          </option>
        ))}
      </select>
      <select
        name="minSalary"
        defaultValue={v("minSalary")}
        className={select}
        aria-label="Minimum salary"
      >
        <option value="">Any salary</option>
        {[30000, 40000, 50000, 60000, 75000, 100000].map((s) => (
          <option key={s} value={s}>
            £{s / 1000}k+ /yr
          </option>
        ))}
      </select>
      <select name="type" defaultValue={v("type")} className={select} aria-label="Employment type">
        <option value="">Any contract</option>
        {EMPLOYMENT_TYPES.filter((t) => t !== "unknown").map((t) => (
          <option key={t} value={t}>
            {EMPLOYMENT_LABEL[t]}
          </option>
        ))}
      </select>
      <select
        name="posted"
        defaultValue={v("posted")}
        className={select}
        aria-label="Posted within"
      >
        <option value="">Any time</option>
        <option value="1">Last 24 hours</option>
        <option value="3">Last 3 days</option>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
      </select>
      <select name="source" defaultValue={v("source")} className={select} aria-label="Source">
        <option value="">All sources</option>
        {SOURCE_TYPES.map((s) => (
          <option key={s} value={s}>
            {SOURCE_LABEL[s]}
          </option>
        ))}
      </select>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-4 lg:justify-end">
        <select
          name="sort"
          defaultValue={v("sort")}
          className={`${select} lg:w-48`}
          aria-label="Sort"
        >
          <option value="newest">Newest first</option>
          <option value="salary">Highest salary</option>
        </select>
        <Link href="/" className="btn btn-secondary">
          Reset
        </Link>
        <button type="submit" className="btn btn-primary px-6">
          Search
        </button>
      </div>
    </form>
  );
}

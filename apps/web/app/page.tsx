import Link from "next/link";
import { APP_CONFIG } from "@ujc/core/config";
import {
  EMPLOYMENT_TYPES,
  REMOTE_TYPES,
  SOURCE_TYPES,
  type EmploymentType,
  type RemoteType,
  type SourceType,
} from "@ujc/core";
import {
  getStats,
  listSourceFilterOptions,
  scopeFor,
  searchJobs,
  type JobSearchParams,
} from "@ujc/core/services";
import { JobList, type JobCardData } from "@/components/job-list";
import { PageSizeSelect } from "@/components/page-size-select";
import { Pagination } from "@/components/pagination";
import { EmptyState } from "@/components/ui";
import { EMPLOYMENT_LABEL, formatSalary, REMOTE_LABEL, SOURCE_LABEL, timeAgo } from "@/lib/format";
import { pageHref, resolvePage, resolvePageSize } from "@/lib/job-list-url";
import { currentUser } from "@/lib/session";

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
    source: pick<SourceType>(one(sp.source), SOURCE_TYPES),
    salaryMin: int(one(sp.minSalary)),
    postedWithinDays: int(one(sp.posted)),
    sort: one(sp.sort) === "salary" ? "salary" : "newest",
    page: resolvePage(one(sp.page)),
    pageSize: resolvePageSize(one(sp.pageSize)),
  };
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const params = parseParams(sp);
  const user = await currentUser();
  const scope = scopeFor(user?.role);
  const [{ data: results, total, pageSize }, stats, sourceOptions] = await Promise.all([
    searchJobs(params, scope),
    getStats(scope),
    listSourceFilterOptions(scope),
  ]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = params.page ?? 1;
  const cards: JobCardData[] = results.map((job) => ({
    clusterId: job.clusterId,
    title: job.title,
    company: job.company,
    place: job.city ?? job.region ?? job.locationRaw,
    salary: formatSalary(job.salaryMin, job.salaryMax, job.salaryPeriod, job.salaryCurrency),
    remote: job.remote,
    employmentType: job.employmentType,
    snippet: job.snippet,
    postedAgo: timeAgo(job.postedAt),
    listingCount: job.listingCount,
    sources: job.sources,
  }));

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

      <Filters sp={sp} sourceOptions={sourceOptions} />

      {stats.jobs === 0 ? (
        <EmptyState title="No jobs yet">
          Go to{" "}
          <Link href="/sources" className="font-medium text-brand-700 underline">
            Crawl settings
          </Link>{" "}
          and press <em>Crawl now</em> (Greenhouse and Lever work without API keys).
        </EmptyState>
      ) : total === 0 ? (
        <EmptyState title="No jobs match these filters">
          <Link href="/" className="font-medium text-brand-700 underline">
            Clear filters
          </Link>
        </EmptyState>
      ) : results.length === 0 ? (
        <EmptyState title="That page doesn't exist">
          <Link href={pageHref("/", sp, pages)} className="font-medium text-brand-700 underline">
            Go to the last page ({pages})
          </Link>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-600">
              {total.toLocaleString()} result{total === 1 ? "" : "s"}
              {pages > 1 && ` · page ${page} of ${pages}`}
            </p>
            <PageSizeSelect value={pageSize} params={sp} />
          </div>
          <Pagination current={page} total={pages} params={sp} />
          <JobList jobs={cards} />
          <Pagination current={page} total={pages} params={sp} />
        </>
      )}
    </div>
  );
}

function Filters({ sp, sourceOptions }: { sp: SP; sourceOptions: SourceType[] }) {
  const v = (k: string) => one(sp[k]) ?? "";
  const select = "input pr-8";
  return (
    <form method="GET" action="/" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      {resolvePageSize(one(sp.pageSize)) !== APP_CONFIG.pagination.defaultPageSize && (
        <input type="hidden" name="pageSize" value={resolvePageSize(one(sp.pageSize))} />
      )}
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
        {sourceOptions.map((s) => (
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

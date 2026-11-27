import { getSql } from "./db";
import { env } from "./env";
import type { EmploymentType, RemoteType, SalaryPeriod, SourceType } from "./types";

export interface JobSearchParams {
  q?: string;
  location?: string;
  remote?: RemoteType;
  minSalary?: number;
  sourceType?: SourceType;
  postedWithinDays?: number;
  employmentType?: EmploymentType;
  sort?: "newest" | "salary";
  page?: number;
  pageSize?: number;
}

export interface Listing {
  jobId: number;
  sourceName: string;
  sourceType: SourceType;
  url: string;
}

export interface JobSearchResult {
  clusterId: number;
  jobId: number;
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
  snippet: string | null;
  postedAt: Date | null;
  listings: Listing[];
}

/**
 * Search returns one row per CLUSTER (i.e. de-duplicated), choosing the richest listing
 * (longest description) as the representative, and attaching every source it appears on.
 */
export async function searchJobs(
  p: JobSearchParams,
): Promise<{ results: JobSearchResult[]; total: number }> {
  const sql = getSql();
  const pageSize = Math.min(p.pageSize ?? 20, 100);
  const page = Math.max(p.page ?? 1, 1);
  const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const rows = await sql<(JobSearchResult & { total: number })[]>`
    WITH reps AS (
      SELECT DISTINCT ON (j.cluster_id) j.*
      FROM jobs j
      WHERE j.cluster_id IS NOT NULL
        AND j.last_seen_at > now() - make_interval(days => ${env().JOB_FRESHNESS_DAYS})
        AND (j.expires_at IS NULL OR j.expires_at > now())
      ORDER BY j.cluster_id, length(coalesce(j.description, '')) DESC, j.posted_at DESC NULLS LAST
    )
    SELECT
      r.cluster_id      AS "clusterId",
      r.id              AS "jobId",
      r.title, r.company,
      r.location_raw    AS "locationRaw",
      r.city, r.region, r.remote,
      r.employment_type AS "employmentType",
      r.salary_min      AS "salaryMin",
      r.salary_max      AS "salaryMax",
      r.salary_period   AS "salaryPeriod",
      r.salary_currency AS "salaryCurrency",
      left(r.description, 280) AS snippet,
      r.posted_at       AS "postedAt",
      (
        SELECT json_agg(json_build_object('jobId', j2.id, 'sourceName', s.name, 'sourceType', s.type, 'url', j2.url) ORDER BY s.name)
        FROM jobs j2 JOIN sources s ON s.id = j2.source_id
        WHERE j2.cluster_id = r.cluster_id
      ) AS listings,
      count(*) OVER()::int AS total
    FROM reps r
    WHERE true
      ${p.q ? sql`AND (r.title ILIKE ${like(p.q)} OR r.company ILIKE ${like(p.q)} OR r.category ILIKE ${like(p.q)})` : sql``}
      ${p.location ? sql`AND (r.city ILIKE ${like(p.location)} OR r.region ILIKE ${like(p.location)} OR r.location_raw ILIKE ${like(p.location)})` : sql``}
      ${p.remote ? sql`AND r.remote = ${p.remote}` : sql``}
      ${p.employmentType ? sql`AND r.employment_type = ${p.employmentType}` : sql``}
      ${p.minSalary ? sql`AND coalesce(r.salary_annual_max, r.salary_annual_min) >= ${p.minSalary}` : sql``}
      ${p.postedWithinDays ? sql`AND r.posted_at > now() - make_interval(days => ${p.postedWithinDays})` : sql``}
      ${p.sourceType ? sql`AND EXISTS (SELECT 1 FROM jobs j3 JOIN sources s3 ON s3.id = j3.source_id WHERE j3.cluster_id = r.cluster_id AND s3.type = ${p.sourceType})` : sql``}
    ORDER BY ${p.sort === "salary" ? sql`coalesce(r.salary_annual_max, r.salary_annual_min) DESC NULLS LAST,` : sql``} r.posted_at DESC NULLS LAST, r.id DESC
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;

  return { results: rows.map(({ total: _t, ...r }) => r), total: rows[0]?.total ?? 0 };
}

export interface ClusterDetail {
  clusterId: number;
  dedupeKey: string;
  jobs: {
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
    postedAt: Date | null;
    lastSeenAt: Date;
    sourceName: string;
    sourceType: SourceType;
  }[];
}

export async function getCluster(clusterId: number): Promise<ClusterDetail | null> {
  const sql = getSql();
  const [cluster] = await sql<{ id: number; dedupeKey: string }[]>`
    SELECT id, dedupe_key AS "dedupeKey" FROM job_clusters WHERE id = ${clusterId}`;
  if (!cluster) return null;
  const jobs = await sql<ClusterDetail["jobs"]>`
    SELECT j.id, j.title, j.company, j.location_raw AS "locationRaw", j.city, j.region, j.remote,
           j.employment_type AS "employmentType", j.salary_min AS "salaryMin", j.salary_max AS "salaryMax",
           j.salary_period AS "salaryPeriod", j.salary_currency AS "salaryCurrency", j.salary_raw AS "salaryRaw",
           j.description, j.category, j.url, j.posted_at AS "postedAt", j.last_seen_at AS "lastSeenAt",
           s.name AS "sourceName", s.type AS "sourceType"
    FROM jobs j JOIN sources s ON s.id = j.source_id
    WHERE j.cluster_id = ${clusterId}
    ORDER BY length(coalesce(j.description, '')) DESC`;
  return { clusterId: cluster.id, dedupeKey: cluster.dedupeKey, jobs };
}

export interface SourceSummary {
  id: number;
  key: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
  lastCrawledAt: Date | null;
  jobCount: number;
  lastRunStatus: string | null;
  lastRunError: string | null;
}

export async function listSources(): Promise<SourceSummary[]> {
  const sql = getSql();
  return sql<SourceSummary[]>`
    SELECT s.id, s.key, s.name, s.type, s.config, s.enabled, s.last_crawled_at AS "lastCrawledAt",
           (SELECT count(*)::int FROM jobs j WHERE j.source_id = s.id) AS "jobCount",
           lr.status AS "lastRunStatus", lr.error AS "lastRunError"
    FROM sources s
    LEFT JOIN LATERAL (
      SELECT status, error FROM crawl_runs r WHERE r.source_id = s.id ORDER BY r.created_at DESC LIMIT 1
    ) lr ON true
    ORDER BY s.type, s.name`;
}

export interface RunSummary {
  id: number;
  sourceName: string;
  sourceType: SourceType;
  status: "queued" | "running" | "succeeded" | "failed";
  trigger: string;
  fetched: number;
  newOrChanged: number;
  processed: number;
  skipped: number;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export async function listRuns(limit = 50): Promise<RunSummary[]> {
  const sql = getSql();
  return sql<RunSummary[]>`
    SELECT r.id, s.name AS "sourceName", s.type AS "sourceType", r.status, r.trigger, r.fetched,
           r.new_or_changed AS "newOrChanged", r.processed, r.skipped, r.error,
           r.created_at AS "createdAt", r.started_at AS "startedAt", r.finished_at AS "finishedAt"
    FROM crawl_runs r JOIN sources s ON s.id = r.source_id
    ORDER BY r.created_at DESC
    LIMIT ${limit}`;
}

export interface Stats {
  jobs: number;
  clusters: number;
  duplicates: number;
  sources: number;
}

export async function getStats(): Promise<Stats> {
  const sql = getSql();
  const [row] = await sql<Stats[]>`
    SELECT
      (SELECT count(*)::int FROM jobs) AS jobs,
      (SELECT count(*)::int FROM job_clusters) AS clusters,
      (SELECT count(*)::int FROM jobs) - (SELECT count(*)::int FROM job_clusters) AS duplicates,
      (SELECT count(*)::int FROM sources WHERE enabled) AS sources`;
  return row!;
}

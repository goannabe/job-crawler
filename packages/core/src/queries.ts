import { getDb, Prisma } from "./db";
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

export async function searchJobs(
  p: JobSearchParams,
): Promise<{ results: JobSearchResult[]; total: number }> {
  const pageSize = Math.min(p.pageSize ?? 20, 100);
  const page = Math.max(p.page ?? 1, 1);
  const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const rows = await getDb().$queryRaw<(JobSearchResult & { total: number })[]>`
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
      ${p.q ? Prisma.sql`AND (r.title ILIKE ${like(p.q)} OR r.company ILIKE ${like(p.q)} OR r.category ILIKE ${like(p.q)})` : Prisma.empty}
      ${p.location ? Prisma.sql`AND (r.city ILIKE ${like(p.location)} OR r.region ILIKE ${like(p.location)} OR r.location_raw ILIKE ${like(p.location)})` : Prisma.empty}
      ${p.remote ? Prisma.sql`AND r.remote = ${p.remote}::remote_type` : Prisma.empty}
      ${p.employmentType ? Prisma.sql`AND r.employment_type = ${p.employmentType}::employment_type` : Prisma.empty}
      ${p.minSalary ? Prisma.sql`AND coalesce(r.salary_annual_max, r.salary_annual_min) >= ${p.minSalary}` : Prisma.empty}
      ${p.postedWithinDays ? Prisma.sql`AND r.posted_at > now() - make_interval(days => ${p.postedWithinDays})` : Prisma.empty}
      ${p.sourceType ? Prisma.sql`AND EXISTS (SELECT 1 FROM jobs j3 JOIN sources s3 ON s3.id = j3.source_id WHERE j3.cluster_id = r.cluster_id AND s3.type = ${p.sourceType}::source_type)` : Prisma.empty}
    ORDER BY ${p.sort === "salary" ? Prisma.sql`coalesce(r.salary_annual_max, r.salary_annual_min) DESC NULLS LAST,` : Prisma.empty} r.posted_at DESC NULLS LAST, r.id DESC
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
  const cluster = await getDb().jobCluster.findUnique({
    where: { id: clusterId },
    include: { jobs: { include: { source: { select: { name: true, type: true } } } } },
  });
  if (!cluster) return null;
  const jobs = cluster.jobs
    .map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      locationRaw: j.locationRaw,
      city: j.city,
      region: j.region,
      remote: j.remote,
      employmentType: j.employmentType,
      salaryMin: j.salaryMin,
      salaryMax: j.salaryMax,
      salaryPeriod: j.salaryPeriod,
      salaryCurrency: j.salaryCurrency,
      salaryRaw: j.salaryRaw,
      description: j.description,
      category: j.category,
      url: j.url,
      postedAt: j.postedAt,
      lastSeenAt: j.lastSeenAt,
      sourceName: j.source.name,
      sourceType: j.source.type,
    }))
    .sort((a, b) => (b.description?.length ?? 0) - (a.description?.length ?? 0));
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
  const rows = await getDb().source.findMany({
    orderBy: [{ type: "asc" }, { name: "asc" }],
    include: {
      _count: { select: { jobs: true } },
      crawlRuns: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, error: true },
      },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    key: s.key,
    name: s.name,
    type: s.type,
    config: s.config as Record<string, unknown>,
    enabled: s.enabled,
    lastCrawledAt: s.lastCrawledAt,
    jobCount: s._count.jobs,
    lastRunStatus: s.crawlRuns[0]?.status ?? null,
    lastRunError: s.crawlRuns[0]?.error ?? null,
  }));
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
  const rows = await getDb().crawlRun.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { source: { select: { name: true, type: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    sourceName: r.source.name,
    sourceType: r.source.type,
    status: r.status,
    trigger: r.trigger,
    fetched: r.fetched,
    newOrChanged: r.newOrChanged,
    processed: r.processed,
    skipped: r.skipped,
    error: r.error,
    createdAt: r.createdAt,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
  }));
}

export interface Stats {
  jobs: number;
  clusters: number;
  duplicates: number;
  sources: number;
}

export async function getStats(): Promise<Stats> {
  const db = getDb();
  const [jobs, clusters, sources] = await Promise.all([
    db.job.count(),
    db.jobCluster.count(),
    db.source.count({ where: { enabled: true } }),
  ]);
  return { jobs, clusters, duplicates: jobs - clusters, sources };
}

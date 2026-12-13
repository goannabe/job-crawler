import { getDb, Prisma } from "../db";
import { env } from "../env";
import type { EmploymentType, RemoteType, RoleCategory, SalaryPeriod, SourceType } from "../types";
import { normalizePaging, type Page } from "./pagination";
import { PUBLIC_SCOPE, seesHidden, visibleSourceSql, type ViewerScope } from "./visibility";

export interface JobSearchParams {
  q?: string;
  location?: string;
  remote?: RemoteType;
  employmentType?: EmploymentType;
  source?: SourceType;
  category?: RoleCategory;
  salaryMin?: number;
  postedWithinDays?: number;
  sort?: "newest" | "salary";
  page?: number;
  pageSize?: number;
}

export interface ClusterSource {
  type: SourceType;
  name: string;
  count: number;
  hidden: boolean;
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
  roleCategory: RoleCategory;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryPeriod: SalaryPeriod | null;
  salaryCurrency: string | null;
  snippet: string | null;
  postedAt: Date | null;
  listingCount: number;
  sources: ClusterSource[];
}

export async function searchJobs(
  p: JobSearchParams,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<Page<JobSearchResult>> {
  const { page, pageSize } = normalizePaging(p.page, p.pageSize);
  const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const fetchPage = (limit: number, offset: number) =>
    getDb().$queryRaw<(JobSearchResult & { total: number })[]>`
    WITH reps AS (
      SELECT DISTINCT ON (j.cluster_id) j.*
      FROM jobs j
      JOIN sources sv ON sv.id = j.source_id
      WHERE j.cluster_id IS NOT NULL
        ${visibleSourceSql("sv", scope)}
        ${p.category ? Prisma.sql`AND j.role_category = ${p.category}::role_category` : Prisma.empty}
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
      r.role_category   AS "roleCategory",
      r.salary_min      AS "salaryMin",
      r.salary_max      AS "salaryMax",
      r.salary_period   AS "salaryPeriod",
      r.salary_currency AS "salaryCurrency",
      left(r.description, 280) AS snippet,
      r.posted_at       AS "postedAt",
      (SELECT count(*)::int FROM jobs jc JOIN sources sc ON sc.id = jc.source_id WHERE jc.cluster_id = r.cluster_id ${visibleSourceSql("sc", scope)}) AS "listingCount",
      (
        SELECT coalesce(json_agg(json_build_object('type', x.type, 'name', x.name, 'count', x.cnt, 'hidden', NOT x.public_visible) ORDER BY x.name), '[]'::json)
        FROM (
          SELECT s.type, s.name, s.public_visible, count(*)::int AS cnt
          FROM jobs j2 JOIN sources s ON s.id = j2.source_id
          WHERE j2.cluster_id = r.cluster_id
            ${visibleSourceSql("s", scope)}
          GROUP BY s.type, s.name, s.public_visible
        ) x
      ) AS sources,
      count(*) OVER()::int AS total
    FROM reps r
    WHERE true
      ${p.q ? Prisma.sql`AND (r.title ILIKE ${like(p.q)} OR r.company ILIKE ${like(p.q)} OR r.category ILIKE ${like(p.q)})` : Prisma.empty}
      ${p.location ? Prisma.sql`AND (r.city ILIKE ${like(p.location)} OR r.region ILIKE ${like(p.location)} OR r.location_raw ILIKE ${like(p.location)})` : Prisma.empty}
      ${p.remote ? Prisma.sql`AND r.remote = ${p.remote}::remote_type` : Prisma.empty}
      ${p.employmentType ? Prisma.sql`AND r.employment_type = ${p.employmentType}::employment_type` : Prisma.empty}
      ${p.salaryMin ? Prisma.sql`AND coalesce(r.salary_annual_max, r.salary_annual_min) >= ${p.salaryMin}` : Prisma.empty}
      ${p.postedWithinDays ? Prisma.sql`AND r.posted_at > now() - make_interval(days => ${p.postedWithinDays})` : Prisma.empty}
      ${p.source ? Prisma.sql`AND EXISTS (SELECT 1 FROM jobs j3 JOIN sources s3 ON s3.id = j3.source_id WHERE j3.cluster_id = r.cluster_id AND s3.type = ${p.source}::source_type ${visibleSourceSql("s3", scope)})` : Prisma.empty}
    ORDER BY ${p.sort === "salary" ? Prisma.sql`coalesce(r.salary_annual_max, r.salary_annual_min) DESC NULLS LAST,` : Prisma.empty} r.posted_at DESC NULLS LAST, r.id DESC
    LIMIT ${limit} OFFSET ${offset}`;

  const rows = await fetchPage(pageSize, (page - 1) * pageSize);
  const total =
    rows.length === 0 && page > 1
      ? ((await fetchPage(1, 0))[0]?.total ?? 0)
      : (rows[0]?.total ?? 0);

  return {
    data: rows.map(({ total: _t, ...r }) => r),
    page,
    pageSize,
    total,
  };
}

export interface JobListingDetail {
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
  hidden: boolean;
}

export interface JobDetail {
  clusterId: number;
  dedupeKey: string;
  jobs: JobListingDetail[];
}

export async function getJob(
  clusterId: number,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<JobDetail | null> {
  const cluster = await getDb().jobCluster.findUnique({
    where: { id: clusterId },
    include: {
      jobs: {
        where: seesHidden(scope) ? {} : { source: { publicVisible: true } },
        include: { source: { select: { name: true, type: true, publicVisible: true } } },
      },
    },
  });
  if (!cluster || cluster.jobs.length === 0) return null;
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
      hidden: !j.source.publicVisible,
    }))
    .sort((a, b) => (b.description?.length ?? 0) - (a.description?.length ?? 0));
  return { clusterId: cluster.id, dedupeKey: cluster.dedupeKey, jobs };
}

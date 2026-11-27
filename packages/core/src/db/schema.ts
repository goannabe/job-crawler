import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { EMPLOYMENT_TYPES, REMOTE_TYPES, SALARY_PERIODS, SOURCE_TYPES } from "../types";

export const sourceTypeEnum = pgEnum("source_type", SOURCE_TYPES);
export const runStatusEnum = pgEnum("run_status", ["queued", "running", "succeeded", "failed"]);
export const remoteTypeEnum = pgEnum("remote_type", REMOTE_TYPES);
export const employmentTypeEnum = pgEnum("employment_type", EMPLOYMENT_TYPES);
export const salaryPeriodEnum = pgEnum("salary_period", SALARY_PERIODS);

const tstz = (name: string) => timestamp(name, { withTimezone: true });

/** A configured place to crawl, e.g. "Adzuna – software jobs" or "Greenhouse – Monzo". */
export const sources = pgTable("sources", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  type: sourceTypeEnum("type").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  enabled: boolean("enabled").notNull().default(true),
  lastCrawledAt: tstz("last_crawled_at"),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

/** One execution of a source crawl, for the "Runs" page and debugging. */
export const crawlRuns = pgTable(
  "crawl_runs",
  {
    id: serial("id").primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    status: runStatusEnum("status").notNull().default("queued"),
    trigger: text("trigger").notNull().default("manual"),
    fetched: integer("fetched").notNull().default(0),
    newOrChanged: integer("new_or_changed").notNull().default(0),
    processed: integer("processed").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    error: text("error"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    startedAt: tstz("started_at"),
    finishedAt: tstz("finished_at"),
  },
  (t) => [
    index("crawl_runs_created_idx").on(t.createdAt),
    index("crawl_runs_source_idx").on(t.sourceId),
  ],
);

/**
 * Bronze layer: payloads exactly as fetched. A new row is only written when the
 * payload's hash changes, so this doubles as a change log.
 */
export const rawJobs = pgTable(
  "raw_jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    crawlRunId: integer("crawl_run_id").references(() => crawlRuns.id, { onDelete: "set null" }),
    sourceJobId: text("source_job_id").notNull(),
    contentHash: text("content_hash").notNull(),
    payload: jsonb("payload").notNull(),
    fetchedAt: tstz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("raw_jobs_source_job_hash_uq").on(t.sourceId, t.sourceJobId, t.contentHash)],
);

/** Gold layer grouping: every job that is "the same posting" shares a cluster. */
export const jobClusters = pgTable("job_clusters", {
  id: serial("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

/** Silver layer: one canonical row per (source, source job id). */
export const jobs = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    sourceJobId: text("source_job_id").notNull(),
    clusterId: integer("cluster_id").references(() => jobClusters.id, { onDelete: "set null" }),
    rawJobId: bigint("raw_job_id", { mode: "number" }),

    url: text("url").notNull(),
    title: text("title").notNull(),
    titleNormalized: text("title_normalized").notNull(),
    company: text("company").notNull(),
    companyNormalized: text("company_normalized").notNull(),

    locationRaw: text("location_raw"),
    city: text("city"),
    region: text("region"),
    postcodeArea: text("postcode_area"),
    remote: remoteTypeEnum("remote").notNull().default("unknown"),
    employmentType: employmentTypeEnum("employment_type").notNull().default("unknown"),

    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    salaryCurrency: text("salary_currency"),
    salaryPeriod: salaryPeriodEnum("salary_period"),
    salaryAnnualMin: integer("salary_annual_min"),
    salaryAnnualMax: integer("salary_annual_max"),
    salaryRaw: text("salary_raw"),

    description: text("description"),
    category: text("category"),
    postedAt: tstz("posted_at"),
    expiresAt: tstz("expires_at"),

    dedupeKey: text("dedupe_key").notNull(),
    contentHash: text("content_hash").notNull(),
    firstSeenAt: tstz("first_seen_at").notNull().defaultNow(),
    lastSeenAt: tstz("last_seen_at").notNull().defaultNow(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("jobs_source_job_uq").on(t.sourceId, t.sourceJobId),
    index("jobs_cluster_idx").on(t.clusterId),
    index("jobs_dedupe_key_idx").on(t.dedupeKey),
    index("jobs_posted_idx").on(t.postedAt),
    index("jobs_last_seen_idx").on(t.lastSeenAt),
  ],
);

export type Source = typeof sources.$inferSelect;
export type CrawlRun = typeof crawlRuns.$inferSelect;
export type JobRow = typeof jobs.$inferSelect;

import { and, eq, inArray, sql } from "drizzle-orm";
import { getAdapter } from "./adapters";
import {
  crawlRuns,
  getDb,
  getSql,
  jobClusters,
  jobs,
  rawJobs,
  sources,
  type Db,
  type Source,
} from "./db";
import { env } from "./env";
import { PoliteHttp } from "./http";
import { normalizeDraft, sha1 } from "./normalize";
import { getQueue, QUEUES, type FetchJobData, type ProcessJobData } from "./queue";
import type { NormalizedJob } from "./types";

type Log = (msg: string) => void;
const defaultLog: Log = (m) => console.log(m);

// ---------------------------------------------------------------------------
// Enqueueing
// ---------------------------------------------------------------------------

/** Creates a run row and puts a fetch job on the queue. Won't double-queue a source that's already in flight. */
export async function enqueueCrawl(
  sourceId: number,
  trigger = "manual",
): Promise<{ runId: number; alreadyActive: boolean }> {
  const db = getDb();
  const [active] = await db
    .select({ id: crawlRuns.id })
    .from(crawlRuns)
    .where(
      and(
        eq(crawlRuns.sourceId, sourceId),
        inArray(crawlRuns.status, ["queued", "running"]),
        sql`${crawlRuns.createdAt} > now() - interval '2 hours'`,
      ),
    )
    .limit(1);
  if (active) return { runId: active.id, alreadyActive: true };

  const [run] = await db
    .insert(crawlRuns)
    .values({ sourceId, trigger })
    .returning({ id: crawlRuns.id });
  await getQueue<FetchJobData>(QUEUES.fetch).add(
    "fetch",
    { sourceId, runId: run!.id },
    { attempts: 1 },
  );
  return { runId: run!.id, alreadyActive: false };
}

/**
 * Queues every enabled source. `skipIfCrawledWithinMinutes` makes the scheduler idempotent:
 * restarting the worker (or a CronJob firing twice) won't re-crawl sources that are still fresh.
 */
export async function enqueueAllEnabled(trigger = "schedule", skipIfCrawledWithinMinutes = 0) {
  const enabled = await getDb()
    .select({ id: sources.id })
    .from(sources)
    .where(
      and(
        eq(sources.enabled, true),
        skipIfCrawledWithinMinutes > 0
          ? sql`(${sources.lastCrawledAt} IS NULL OR ${sources.lastCrawledAt} < now() - make_interval(mins => ${skipIfCrawledWithinMinutes}))`
          : undefined,
      ),
    );
  return Promise.all(enabled.map((s) => enqueueCrawl(s.id, trigger)));
}

export async function enqueueProcess(runId: number, rawIds: number[]) {
  await getQueue<ProcessJobData>(QUEUES.process).add(
    "process",
    { runId, rawIds },
    { attempts: 3, backoff: { type: "exponential", delay: 2000 } },
  );
}

// ---------------------------------------------------------------------------
// Stage 1: fetch -> raw (bronze)
// ---------------------------------------------------------------------------

/**
 * Runs a source adapter and stores what it returns. Only payloads whose hash changed
 * are inserted (unique index on source+id+hash), and only those are handed to `onNewRaw`.
 * `onNewRaw` is a parameter so the same code runs via the queue or inline from the CLI.
 */
export async function runFetch(
  sourceId: number,
  runId: number,
  onNewRaw: (rawIds: number[]) => Promise<void>,
  log: Log = defaultLog,
) {
  const db = getDb();
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!source) throw new Error(`Source ${sourceId} not found`);

  await db
    .update(crawlRuns)
    .set({ status: "running", startedAt: new Date(), error: null })
    .where(eq(crawlRuns.id, runId));
  try {
    const adapter = getAdapter(source.type);
    const e = env();
    const missing = adapter.requiredEnv.filter((k) => !e[k]);
    if (missing.length)
      throw new Error(
        `Missing env var(s): ${missing.join(", ")}. Add them to .env — see SERVERS.md.`,
      );
    const config = adapter.configSchema.parse(source.config);
    const http = new PoliteHttp({
      userAgent: e.CRAWLER_USER_AGENT,
      minDelayMs: e.CRAWLER_MIN_DELAY_MS,
    });

    let fetched = 0;
    let newOrChanged = 0;
    for await (const batch of adapter.crawl(config, { http, env: e, log })) {
      const unique = [...new Map(batch.map((r) => [r.sourceJobId, r])).values()];
      if (!unique.length) continue;

      const inserted = await db
        .insert(rawJobs)
        .values(
          unique.map((r) => ({
            sourceId,
            crawlRunId: runId,
            sourceJobId: r.sourceJobId,
            contentHash: sha1(r.hashInput ?? r.payload),
            payload: r.payload,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: rawJobs.id });

      // Unchanged postings: just mark them as still live.
      await db
        .update(jobs)
        .set({ lastSeenAt: new Date() })
        .where(
          and(
            eq(jobs.sourceId, sourceId),
            inArray(
              jobs.sourceJobId,
              unique.map((r) => r.sourceJobId),
            ),
          ),
        );

      fetched += unique.length;
      newOrChanged += inserted.length;
      await db.update(crawlRuns).set({ fetched, newOrChanged }).where(eq(crawlRuns.id, runId));
      if (inserted.length) await onNewRaw(inserted.map((r) => r.id));
    }

    await db
      .update(crawlRuns)
      .set({ status: "succeeded", finishedAt: new Date() })
      .where(eq(crawlRuns.id, runId));
    await db.update(sources).set({ lastCrawledAt: new Date() }).where(eq(sources.id, sourceId));
    log(`[run ${runId}] ${source.key}: fetched ${fetched}, new/changed ${newOrChanged}`);
    return { fetched, newOrChanged };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(crawlRuns)
      .set({ status: "failed", finishedAt: new Date(), error: message.slice(0, 2000) })
      .where(eq(crawlRuns.id, runId));
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Stage 2: raw -> normalised job (silver) -> cluster (gold)
// ---------------------------------------------------------------------------

/** Upserts the cluster for a dedupe key and returns its id. ON CONFLICT makes this race-safe across workers. */
async function assignCluster(tx: Db, dedupeKey: string): Promise<number> {
  const [row] = await tx
    .insert(jobClusters)
    .values({ dedupeKey })
    .onConflictDoUpdate({
      target: jobClusters.dedupeKey,
      set: { dedupeKey: sql`excluded.dedupe_key` },
    })
    .returning({ id: jobClusters.id });
  return row!.id;
}

async function upsertJob(db: Db, sourceId: number, rawJobId: number, job: NormalizedJob) {
  await db.transaction(async (tx) => {
    const clusterId = await assignCluster(tx as unknown as Db, job.dedupeKey);
    const values = { ...job, sourceId, rawJobId, clusterId };
    const now = new Date();
    await tx
      .insert(jobs)
      .values(values)
      .onConflictDoUpdate({
        target: [jobs.sourceId, jobs.sourceJobId],
        set: { ...values, updatedAt: now, lastSeenAt: now },
      });
  });
}

export async function processRawBatch(
  runId: number | null,
  rawIds: number[],
  log: Log = defaultLog,
) {
  const db = getDb();
  const rows = await db
    .select({ raw: rawJobs, source: sources })
    .from(rawJobs)
    .innerJoin(sources, eq(rawJobs.sourceId, sources.id))
    .where(inArray(rawJobs.id, rawIds));

  const configCache = new Map<number, unknown>();
  const configFor = (s: Source) => {
    if (!configCache.has(s.id))
      configCache.set(s.id, getAdapter(s.type).configSchema.parse(s.config));
    return configCache.get(s.id);
  };

  let processed = 0;
  let skipped = 0;
  for (const { raw, source } of rows) {
    try {
      const draft = getAdapter(source.type).toDraft(raw.payload, configFor(source));
      if (!draft || !draft.url || !draft.title) {
        // Filtered out (e.g. not in the UK). If an earlier version was stored, it no longer qualifies.
        await db
          .delete(jobs)
          .where(and(eq(jobs.sourceId, source.id), eq(jobs.sourceJobId, raw.sourceJobId)));
        skipped++;
        continue;
      }
      const job = normalizeDraft({ ...draft, sourceJobId: raw.sourceJobId });
      await upsertJob(db, source.id, raw.id, job);
      processed++;
    } catch (err) {
      skipped++;
      log(`raw ${raw.id} (${source.key}/${raw.sourceJobId}) failed: ${(err as Error).message}`);
    }
  }

  if (runId != null) {
    await db
      .update(crawlRuns)
      .set({
        processed: sql`${crawlRuns.processed} + ${processed}`,
        skipped: sql`${crawlRuns.skipped} + ${skipped}`,
      })
      .where(eq(crawlRuns.id, runId));
  }
  return { processed, skipped };
}

/**
 * Re-normalises the latest stored payload of every job for a source (or all sources)
 * without touching the network. This is what the bronze layer buys you: fix a parser,
 * replay history.
 */
export async function reprocessStored(sourceId?: number, log: Log = defaultLog) {
  const sqlc = getSql();
  const latest = await sqlc<{ id: number }[]>`
    SELECT DISTINCT ON (source_id, source_job_id) id
    FROM raw_jobs
    ${sourceId ? sqlc`WHERE source_id = ${sourceId}` : sqlc``}
    ORDER BY source_id, source_job_id, fetched_at DESC, id DESC`;
  const ids = latest.map((r) => Number(r.id));
  let processed = 0;
  let skipped = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const res = await processRawBatch(null, ids.slice(i, i + 200), log);
    processed += res.processed;
    skipped += res.skipped;
  }
  await cleanupEmptyClusters();
  return { processed, skipped };
}

/** Clusters can become empty when a job's title/location changes and it moves to another cluster. */
export async function cleanupEmptyClusters(): Promise<number> {
  const res = await getSql()`
    DELETE FROM job_clusters c
    WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.cluster_id = c.id)`;
  return res.count;
}

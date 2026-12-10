import { getAdapter } from "./adapters";
import { getDb, Prisma, type Source } from "./db";
import { env } from "./env";
import { PoliteHttp } from "./http";
import { normalizeDraft, sha1 } from "./normalize";
import { getQueue, QUEUES, type FetchJobData, type ProcessJobData } from "./queue";
import type { NormalizedJob } from "./types";

type Log = (msg: string) => void;
const defaultLog: Log = (m) => console.log(m);

export const STALE_RUN_MS = 2 * 60 * 60 * 1000;

export async function enqueueCrawl(
  sourceId: number,
  trigger = "manual",
): Promise<{ runId: number; alreadyActive: boolean }> {
  const db = getDb();
  const active = await db.crawlRun.findFirst({
    where: {
      sourceId,
      status: { in: ["queued", "running"] },
      createdAt: { gt: new Date(Date.now() - STALE_RUN_MS) },
    },
    select: { id: true },
  });
  if (active) return { runId: active.id, alreadyActive: true };

  const run = await db.crawlRun.create({ data: { sourceId, trigger }, select: { id: true } });
  await getQueue<FetchJobData>(QUEUES.fetch).add(
    "fetch",
    { sourceId, runId: run.id },
    { attempts: 1 },
  );
  return { runId: run.id, alreadyActive: false };
}

export async function enqueueAllEnabled(trigger = "schedule", skipIfCrawledWithinMinutes = 0) {
  const enabled = await getDb().source.findMany({
    where: {
      enabled: true,
      ...(skipIfCrawledWithinMinutes > 0
        ? {
            OR: [
              { lastCrawledAt: null },
              { lastCrawledAt: { lt: new Date(Date.now() - skipIfCrawledWithinMinutes * 60_000) } },
            ],
          }
        : {}),
    },
    select: { id: true },
  });
  return Promise.all(enabled.map((s) => enqueueCrawl(s.id, trigger)));
}

export async function enqueueProcess(runId: number, rawIds: number[]) {
  await getQueue<ProcessJobData>(QUEUES.process).add(
    "process",
    { runId, rawIds },
    { attempts: 3, backoff: { type: "exponential", delay: 2000 } },
  );
}

export async function runFetch(
  sourceId: number,
  runId: number,
  onNewRaw: (rawIds: number[]) => Promise<void>,
  log: Log = defaultLog,
  opts: { expireQueuedBefore?: Date } = {},
) {
  const db = getDb();
  const source = await db.source.findUnique({ where: { id: sourceId } });
  if (!source) throw new Error(`Source ${sourceId} not found`);

  const run = await db.crawlRun.findUniqueOrThrow({ where: { id: runId } });
  if (opts.expireQueuedBefore && run.createdAt < opts.expireQueuedBefore) {
    await db.crawlRun.update({
      where: { id: runId },
      data: {
        status: "failed",
        finishedAt: new Date(),
        error: "expired: queued more than 2 hours before the worker started, not run",
      },
    });
    log(`[run ${runId}] ${source.key}: expired, skipped`);
    return { fetched: 0, newOrChanged: 0 };
  }

  await db.crawlRun.update({
    where: { id: runId },
    data: { status: "running", startedAt: new Date(), error: null },
  });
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

      const inserted = await db.rawJob.createManyAndReturn({
        data: unique.map((r) => ({
          sourceId,
          crawlRunId: runId,
          sourceJobId: r.sourceJobId,
          contentHash: sha1(r.hashInput ?? r.payload),
          payload: r.payload as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
        select: { id: true },
      });

      await db.job.updateMany({
        where: { sourceId, sourceJobId: { in: unique.map((r) => r.sourceJobId) } },
        data: { lastSeenAt: new Date() },
      });

      fetched += unique.length;
      newOrChanged += inserted.length;
      await db.crawlRun.update({ where: { id: runId }, data: { fetched, newOrChanged } });
      if (inserted.length) await onNewRaw(inserted.map((r) => Number(r.id)));
    }

    await db.crawlRun.update({
      where: { id: runId },
      data: { status: "succeeded", finishedAt: new Date() },
    });
    await db.source.update({ where: { id: sourceId }, data: { lastCrawledAt: new Date() } });
    log(`[run ${runId}] ${source.key}: fetched ${fetched}, new/changed ${newOrChanged}`);
    return { fetched, newOrChanged };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.crawlRun.update({
      where: { id: runId },
      data: { status: "failed", finishedAt: new Date(), error: message.slice(0, 2000) },
    });
    throw err;
  }
}

async function assignCluster(tx: Prisma.TransactionClient, dedupeKey: string): Promise<number> {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    INSERT INTO job_clusters (dedupe_key)
    VALUES (${dedupeKey})
    ON CONFLICT (dedupe_key) DO UPDATE SET dedupe_key = EXCLUDED.dedupe_key
    RETURNING id`;
  return rows[0]!.id;
}

async function upsertJob(
  db: ReturnType<typeof getDb>,
  sourceId: number,
  rawJobId: number,
  job: NormalizedJob,
) {
  await db.$transaction(async (tx) => {
    const clusterId = await assignCluster(tx, job.dedupeKey);
    const values = { ...job, sourceId, rawJobId: BigInt(rawJobId), clusterId };
    const now = new Date();
    await tx.job.upsert({
      where: { sourceId_sourceJobId: { sourceId, sourceJobId: job.sourceJobId } },
      create: values,
      update: { ...values, updatedAt: now, lastSeenAt: now },
    });
  });
}

export async function processRawBatch(
  runId: number | null,
  rawIds: number[],
  log: Log = defaultLog,
) {
  const db = getDb();
  const rows = await db.rawJob.findMany({
    where: { id: { in: rawIds.map((id) => BigInt(id)) } },
    include: { source: true },
  });

  const configCache = new Map<number, unknown>();
  const configFor = (s: Source) => {
    if (!configCache.has(s.id))
      configCache.set(s.id, getAdapter(s.type).configSchema.parse(s.config));
    return configCache.get(s.id);
  };

  let processed = 0;
  let skipped = 0;
  for (const raw of rows) {
    const source = raw.source;
    try {
      const draft = getAdapter(source.type).toDraft(raw.payload, configFor(source));
      if (!draft || !draft.url || !draft.title) {
        await db.job.deleteMany({ where: { sourceId: source.id, sourceJobId: raw.sourceJobId } });
        skipped++;
        continue;
      }
      const job = normalizeDraft({ ...draft, sourceJobId: raw.sourceJobId });
      await upsertJob(db, source.id, Number(raw.id), job);
      processed++;
    } catch (err) {
      skipped++;
      log(`raw ${raw.id} (${source.key}/${raw.sourceJobId}) failed: ${(err as Error).message}`);
    }
  }

  if (runId != null) {
    await db.crawlRun.update({
      where: { id: runId },
      data: { processed: { increment: processed }, skipped: { increment: skipped } },
    });
  }
  return { processed, skipped };
}

export async function reprocessStored(sourceId?: number, log: Log = defaultLog) {
  const latest = await getDb().$queryRaw<{ id: bigint }[]>`
    SELECT DISTINCT ON (source_id, source_job_id) id
    FROM raw_jobs
    ${sourceId ? Prisma.sql`WHERE source_id = ${sourceId}` : Prisma.empty}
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

export async function cleanupEmptyClusters(): Promise<number> {
  const res = await getDb().jobCluster.deleteMany({ where: { jobs: { none: {} } } });
  return res.count;
}

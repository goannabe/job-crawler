import { APP_CONFIG } from "./config";
import { getAdapter } from "./adapters";
import { getDb, Prisma, type Source } from "./db";
import { env } from "./env";
import { PoliteHttp } from "./http";
import { withCrawlStartLock } from "./services/crawl-lock";
import { sharedThrottle } from "./throttle";
import { enabledProviderTypes, getCrawlSettings } from "./services/crawl-settings";
import { claimAllowance, getUsage, remainingToday } from "./services/usage";
import { isUkJob, normalizeDraft, sha1 } from "./normalize";
import { getQueue, QUEUES, type FetchJobData, type ProcessJobData } from "./queue";
import type { NormalizedJob, RawRecord } from "./types";

type Log = (msg: string) => void;
const defaultLog: Log = (m) => console.log(m);

export async function dispatchFetch(sourceId: number, runId: number): Promise<void> {
  await getQueue<FetchJobData>(QUEUES.fetch).add("fetch", { sourceId, runId }, { attempts: 1 });
}

export async function createRunIfIdle(
  sourceId: number,
  trigger: string,
): Promise<{ runId: number; alreadyActive: boolean }> {
  return withCrawlStartLock(async (tx) => {
    const active = await tx.crawlRun.findFirst({
      where: {
        sourceId,
        status: { in: ["queued", "running"] },
        createdAt: { gt: new Date(Date.now() - APP_CONFIG.crawl.staleRunMs) },
      },
      select: { id: true },
    });
    if (active) return { runId: active.id, alreadyActive: true };
    const run = await tx.crawlRun.create({ data: { sourceId, trigger }, select: { id: true } });
    return { runId: run.id, alreadyActive: false };
  });
}

export async function expireStaleRuns(now: Date = new Date()): Promise<number> {
  const res = await getDb().crawlRun.updateMany({
    where: {
      status: { in: ["queued", "running"] },
      createdAt: { lt: new Date(now.getTime() - APP_CONFIG.crawl.staleRunMs) },
    },
    data: {
      status: "failed",
      finishedAt: now,
      error: "expired: still queued or running after 2 hours, marked failed",
    },
  });
  return res.count;
}

export async function enqueueCrawl(
  sourceId: number,
  trigger = "manual",
  dispatch: typeof dispatchFetch = dispatchFetch,
): Promise<{ runId: number; alreadyActive: boolean }> {
  const db = getDb();
  const found = await createRunIfIdle(sourceId, trigger);
  if (!found.alreadyActive) {
    try {
      await dispatch(sourceId, found.runId);
    } catch (err) {
      await db.crawlRun.updateMany({
        where: { id: found.runId, status: "queued" },
        data: { status: "failed", finishedAt: new Date(), error: "could not be queued" },
      });
      throw err;
    }
  }
  return found;
}

export async function enqueueAllEnabled(
  trigger = "schedule",
  skipIfCrawledWithinMinutes = 0,
  log: Log = defaultLog,
) {
  const settings = await getCrawlSettings();
  const usage = await getUsage(settings);
  const types = enabledProviderTypes(settings).filter((t) => {
    if (usage[t].remaining > 0) return true;
    log(`${t}: daily limit of ${usage[t].limit} reached, not enqueued`);
    return false;
  });
  const enabled = await getDb().source.findMany({
    where: {
      type: { in: types },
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

function isAcceptable(
  adapter: ReturnType<typeof getAdapter>,
  config: unknown,
  payload: unknown,
): boolean {
  try {
    const draft = adapter.toDraft(payload, config as never);
    if (!draft || !draft.url || !draft.title) return false;
    return isUkJob(
      {
        locationRaw: draft.locationRaw,
        locationHints: draft.locationHints,
        countryCode: draft.countryCode,
      },
      adapter.ukBoard,
    );
  } catch {
    return false;
  }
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
    const notConfigured = adapter.notConfiguredReason?.(e);
    if (notConfigured) {
      await db.crawlRun.update({
        where: { id: runId },
        data: { status: "succeeded", finishedAt: new Date(), note: notConfigured },
      });
      log(`[run ${runId}] ${source.key}: skipped, ${notConfigured}`);
      return { fetched: 0, newOrChanged: 0 };
    }
    const missing = adapter.requiredEnv.filter((k) => !e[k]);
    if (missing.length)
      throw new Error(
        `Missing env var(s): ${missing.join(", ")}. Add them to .env — see SERVERS.md.`,
      );
    const config = adapter.configSchema.parse(source.config);
    const settings = await getCrawlSettings();
    const budget = await remainingToday(source.type);
    if (budget <= 0) {
      await db.crawlRun.update({
        where: { id: runId },
        data: { status: "succeeded", finishedAt: new Date(), limitReached: true },
      });
      log(`[run ${runId}] ${source.key}: daily ${source.type} limit reached, skipped`);
      return { fetched: 0, newOrChanged: 0 };
    }
    let limitReached = false;
    let skipNote = null as string | null;
    const http = new PoliteHttp({
      userAgent: e.CRAWLER_USER_AGENT,
      minDelayMs: e.CRAWLER_MIN_DELAY_MS,
      throttle: sharedThrottle(),
    });

    const accepted = new Set<string>();
    const rejected = new Set<string>();
    let newOrChanged = 0;
    const crawlCtx = {
      http,
      env: e,
      log,
      settings,
      budget,
      lastCrawledAt: source.lastCrawledAt,
      markLimitReached: () => {
        limitReached = true;
      },
      skipRun: (note: string) => {
        skipNote = note;
      },
    };
    for await (const batch of adapter.crawl(config, crawlCtx)) {
      const fresh = new Map<string, RawRecord>();
      for (const r of batch) {
        if (accepted.has(r.sourceJobId) || rejected.has(r.sourceJobId) || fresh.has(r.sourceJobId))
          continue;
        if (isAcceptable(adapter, config, r.payload)) fresh.set(r.sourceJobId, r);
        else rejected.add(r.sourceJobId);
      }
      if (!fresh.size) continue;

      const claimed = await claimAllowance(runId, source.type, fresh.size);
      const unique = [...fresh.values()].slice(0, claimed);
      const cut = claimed < fresh.size;
      if (cut) limitReached = true;

      if (unique.length) {
        for (const r of unique) accepted.add(r.sourceJobId);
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

        newOrChanged += inserted.length;
        await db.crawlRun.update({ where: { id: runId }, data: { newOrChanged } });
        if (inserted.length) await onNewRaw(inserted.map((r) => Number(r.id)));
      }
      if (cut) break;
    }
    const fetched = accepted.size;

    if (skipNote) {
      await db.crawlRun.update({
        where: { id: runId },
        data: { status: "succeeded", finishedAt: new Date(), note: skipNote },
      });
      log(`[run ${runId}] ${source.key}: skipped, ${skipNote}`);
      return { fetched: 0, newOrChanged: 0 };
    }

    await db.crawlRun.update({
      where: { id: runId },
      data: { status: "succeeded", finishedAt: new Date(), limitReached },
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
  preserveSeen: Date | null = null,
) {
  await db.$transaction(async (tx) => {
    const clusterId = await assignCluster(tx, job.dedupeKey);
    const values = { ...job, sourceId, rawJobId: BigInt(rawJobId), clusterId };
    const now = new Date();
    await tx.job.upsert({
      where: { sourceId_sourceJobId: { sourceId, sourceJobId: job.sourceJobId } },
      create: preserveSeen
        ? {
            ...values,
            firstSeenAt: preserveSeen,
            lastSeenAt: preserveSeen,
            updatedAt: preserveSeen,
          }
        : values,
      update: preserveSeen ? values : { ...values, updatedAt: now, lastSeenAt: now },
    });
  });
}

export interface RejectedRaw {
  sourceKey: string;
  sourceJobId: string;
  title: string | null;
  location: string | null;
  reason: "no_draft" | "not_uk";
  hadJob: boolean;
}

export interface ProcessOptions {
  dryRun?: boolean;
  preserveSeen?: boolean;
}

export async function processRawBatch(
  runId: number | null,
  rawIds: number[],
  log: Log = defaultLog,
  opts: ProcessOptions = {},
) {
  const db = getDb();
  const dryRun = opts.dryRun ?? false;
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
  const rejected: RejectedRaw[] = [];
  for (const raw of rows) {
    const source = raw.source;
    try {
      const adapter = getAdapter(source.type);
      const draft = adapter.toDraft(raw.payload, configFor(source));
      const invalid = !draft || !draft.url || !draft.title;
      const notUk =
        !invalid &&
        !isUkJob(
          {
            locationRaw: draft.locationRaw,
            locationHints: draft.locationHints,
            countryCode: draft.countryCode,
          },
          adapter.ukBoard,
        );
      if (invalid || notUk) {
        const where = { sourceId: source.id, sourceJobId: raw.sourceJobId };
        const hadJob = dryRun
          ? (await db.job.count({ where })) > 0
          : (await db.job.deleteMany({ where })).count > 0;
        rejected.push({
          sourceKey: source.key,
          sourceJobId: raw.sourceJobId,
          title: draft?.title ?? null,
          location: draft?.locationRaw ?? draft?.locationHints?.[0] ?? null,
          reason: invalid ? "no_draft" : "not_uk",
          hadJob,
        });
        skipped++;
        continue;
      }
      if (!dryRun) {
        const job = normalizeDraft(
          { ...draft, sourceJobId: raw.sourceJobId },
          { sourceType: source.type },
        );
        await upsertJob(
          db,
          source.id,
          Number(raw.id),
          job,
          opts.preserveSeen ? raw.fetchedAt : null,
        );
      }
      processed++;
    } catch (err) {
      skipped++;
      log(`raw ${raw.id} (${source.key}/${raw.sourceJobId}) failed: ${(err as Error).message}`);
    }
  }

  if (runId != null && !dryRun) {
    await db.crawlRun.update({
      where: { id: runId },
      data: { processed: { increment: processed }, skipped: { increment: skipped } },
    });
  }
  return { processed, skipped, rejected };
}

export interface ReprocessOptions {
  dryRun?: boolean;
}

export interface ReprocessSourceSummary {
  sourceKey: string;
  wouldRemove: number;
  examples: { title: string | null; location: string | null; reason: RejectedRaw["reason"] }[];
}

export async function reprocessStored(
  sourceId?: number,
  log: Log = defaultLog,
  opts: ReprocessOptions = {},
) {
  const dryRun = opts.dryRun ?? false;
  const latest = await getDb().$queryRaw<{ id: bigint }[]>`
    SELECT DISTINCT ON (source_id, source_job_id) id
    FROM raw_jobs
    ${sourceId ? Prisma.sql`WHERE source_id = ${sourceId}` : Prisma.empty}
    ORDER BY source_id, source_job_id, fetched_at DESC, id DESC`;
  const ids = latest.map((r) => Number(r.id));
  let processed = 0;
  let skipped = 0;
  const perSource = new Map<string, ReprocessSourceSummary>();
  for (let i = 0; i < ids.length; i += 200) {
    const res = await processRawBatch(null, ids.slice(i, i + 200), log, {
      dryRun,
      preserveSeen: true,
    });
    processed += res.processed;
    skipped += res.skipped;
    for (const r of res.rejected) {
      if (!r.hadJob) continue;
      const entry = perSource.get(r.sourceKey) ?? {
        sourceKey: r.sourceKey,
        wouldRemove: 0,
        examples: [],
      };
      entry.wouldRemove++;
      if (entry.examples.length < 5)
        entry.examples.push({ title: r.title, location: r.location, reason: r.reason });
      perSource.set(r.sourceKey, entry);
    }
  }
  const emptyClustersRemoved = dryRun ? 0 : await cleanupEmptyClusters();
  return {
    processed,
    skipped,
    dryRun,
    emptyClustersRemoved,
    removed: [...perSource.values()].sort((a, b) => a.sourceKey.localeCompare(b.sourceKey)),
  };
}

export async function cleanupEmptyClusters(): Promise<number> {
  const res = await getDb().jobCluster.deleteMany({ where: { jobs: { none: {} } } });
  return res.count;
}

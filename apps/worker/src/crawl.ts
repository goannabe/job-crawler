/**
 * CLI for triggering crawls.
 *
 *   npm run crawl -- --list                     list sources
 *   npm run crawl -- --all                      queue every enabled source (worker must be running)
 *   npm run crawl -- greenhouse-monzo           queue one source by key
 *   npm run crawl -- greenhouse-monzo --inline  run fetch + process in this process (no worker/Redis queue needed)
 *   npm run crawl -- --reprocess [key]          re-normalise stored raw payloads, no network
 *
 * Also the entrypoint for a Kubernetes CronJob later (`--all`).
 */
import { closeDb, crawlRuns, getDb, sources } from "@ujc/core/db";
import {
  enqueueAllEnabled,
  enqueueCrawl,
  processRawBatch,
  reprocessStored,
  runFetch,
} from "@ujc/core/pipeline";
import { closeQueues } from "@ujc/core/queue";
import { eq } from "drizzle-orm";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const key = args.find((a) => !a.startsWith("--"));
const db = getDb();

async function findSource(k: string) {
  const [s] = await db.select().from(sources).where(eq(sources.key, k));
  if (!s) throw new Error(`No source with key "${k}". Try: npm run crawl -- --list`);
  return s;
}

try {
  if (flag("--list")) {
    const all = await db.select().from(sources).orderBy(sources.type, sources.key);
    console.table(
      all.map((s) => ({
        key: s.key,
        type: s.type,
        enabled: s.enabled,
        lastCrawledAt: s.lastCrawledAt?.toISOString() ?? "-",
      })),
    );
  } else if (flag("--reprocess")) {
    const s = key ? await findSource(key) : undefined;
    const res = await reprocessStored(s?.id);
    console.log(`Reprocessed: ${res.processed} jobs upserted, ${res.skipped} skipped.`);
  } else if (flag("--all")) {
    // --fresh-only: skip sources crawled in the last N minutes (useful for a K8s CronJob).
    const freshIdx = args.indexOf("--fresh-only");
    const skipMins = freshIdx >= 0 ? Number(args[freshIdx + 1] ?? 60) : 0;
    const runs = await enqueueAllEnabled("cli", Number.isFinite(skipMins) ? skipMins : 0);
    console.log(
      `Queued ${runs.filter((r) => !r.alreadyActive).length} crawl(s); ${runs.filter((r) => r.alreadyActive).length} already in flight.`,
    );
  } else if (key && flag("--inline")) {
    const s = await findSource(key);
    const [run] = await db
      .insert(crawlRuns)
      .values({ sourceId: s.id, trigger: "cli-inline" })
      .returning({ id: crawlRuns.id });
    let processed = 0;
    let skipped = 0;
    await runFetch(s.id, run!.id, async (rawIds) => {
      const r = await processRawBatch(run!.id, rawIds);
      processed += r.processed;
      skipped += r.skipped;
    });
    console.log(`Done: ${processed} jobs upserted, ${skipped} skipped (e.g. outside the UK).`);
  } else if (key) {
    const s = await findSource(key);
    const { runId, alreadyActive } = await enqueueCrawl(s.id, "cli");
    console.log(
      alreadyActive
        ? `Run ${runId} for ${key} is already in flight.`
        : `Queued run ${runId} for ${key}. Watch it on /runs.`,
    );
  } else {
    console.log(
      "Usage: npm run crawl -- [--list | --all | <source-key> [--inline] | --reprocess [source-key]]",
    );
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closeQueues();
  await closeDb();
}

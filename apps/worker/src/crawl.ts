import { closeDb, getDb } from "@ujc/core/db";
import {
  enqueueAllEnabled,
  enqueueCrawl,
  processRawBatch,
  reprocessStored,
  runFetch,
} from "@ujc/core/pipeline";
import { closeQueues } from "@ujc/core/queue";
import { getCrawlSettings } from "@ujc/core/services";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const KNOWN_FLAGS = ["--list", "--all", "--reprocess", "--dry-run", "--inline", "--fresh-only"];
const USAGE =
  "Usage: npm run crawl -- [--list | --all [--fresh-only N] | <source-key> [--inline] | --reprocess [source-key] [--dry-run]]";
const unknownFlags = args.filter((a) => a.startsWith("--") && !KNOWN_FLAGS.includes(a));
if (unknownFlags.length > 0 || (flag("--dry-run") && !flag("--reprocess"))) {
  console.error(
    unknownFlags.length > 0
      ? `Unknown option: ${unknownFlags.join(", ")}\n${USAGE}`
      : `--dry-run only works with --reprocess\n${USAGE}`,
  );
  process.exit(1);
}
const key = args.find((a) => !a.startsWith("--"));
const db = getDb();

async function findSource(k: string) {
  const s = await db.source.findUnique({ where: { key: k } });
  if (!s) throw new Error(`No source with key "${k}". Try: npm run crawl -- --list`);
  return s;
}

try {
  if (flag("--list")) {
    const { providers } = await getCrawlSettings();
    const all = await db.source.findMany({ orderBy: [{ type: "asc" }, { key: "asc" }] });
    console.table(
      all.map((s) => ({
        key: s.key,
        type: s.type,
        providerOn: providers[s.type],
        lastCrawledAt: s.lastCrawledAt?.toISOString() ?? "-",
      })),
    );
  } else if (flag("--reprocess")) {
    const s = key ? await findSource(key) : undefined;
    const dryRun = flag("--dry-run");
    const res = await reprocessStored(s?.id, undefined, { dryRun });
    if (dryRun) {
      const total = res.removed.reduce((n, r) => n + r.wouldRemove, 0);
      console.log(
        `Dry run: ${res.processed} stored postings would be kept, ${total} stored job(s) would be removed. Nothing was changed.`,
      );
      for (const r of res.removed) {
        console.log(`\n${r.sourceKey}: ${r.wouldRemove} would be removed`);
        for (const e of r.examples)
          console.log(
            `  - ${e.title ?? "(no title)"} | ${e.location ?? "(no location)"} | ${e.reason}`,
          );
      }
    } else {
      console.log(
        `Reprocessed: ${res.processed} jobs upserted, ${res.skipped} skipped, ${res.emptyClustersRemoved} empty cluster(s) removed.`,
      );
    }
  } else if (flag("--all")) {
    const freshIdx = args.indexOf("--fresh-only");
    const skipMins = freshIdx >= 0 ? Number(args[freshIdx + 1] ?? 60) : 0;
    const runs = await enqueueAllEnabled("cli", Number.isFinite(skipMins) ? skipMins : 0);
    console.log(
      `Queued ${runs.filter((r) => !r.alreadyActive).length} crawl(s); ${runs.filter((r) => r.alreadyActive).length} already in flight.`,
    );
  } else if (key && flag("--inline")) {
    const s = await findSource(key);
    const run = await db.crawlRun.create({
      data: { sourceId: s.id, trigger: "cli-inline" },
      select: { id: true },
    });
    let processed = 0;
    let skipped = 0;
    await runFetch(s.id, run.id, async (rawIds) => {
      const r = await processRawBatch(run.id, rawIds);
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
    console.log(USAGE);
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closeQueues();
  await closeDb();
}

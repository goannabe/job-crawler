import { closeDb, getDb, useDirectDatabase } from "@ujc/core/db";
import { env } from "@ujc/core/env";
import { enqueueAllEnabled, enqueueCrawl, reprocessStored } from "@ujc/core/pipeline";
import { closeQueues } from "@ujc/core/queue";
import { crawlRunner, getCrawlSettings, requestGithubCrawl } from "@ujc/core/services";
import { installCancelHandlers } from "@ujc/core/inline";
import {
  parseCrawlArgs,
  runDispatchCommand,
  runInlineCommand,
  USAGE,
  withDefaults,
} from "./crawl-commands";

useDirectDatabase();

const args = process.argv.slice(2);
const runner = crawlRunner(env());
const parsed = parseCrawlArgs(args, runner);
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(1);
}
const { flags, key, freshMinutes } = parsed.value;
const flag = (f: string) => flags.has(f);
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
  } else if (flag("--inline")) {
    installCancelHandlers({
      on: (sig, handler) => process.on(sig, handler),
      exit: (code) => process.exit(code),
      log: (m) => console.error(m),
    });
    const code = await runInlineCommand(
      { key, all: flag("--all") },
      withDefaults(findSource, (m) => console.log(m)),
    );
    if (code !== 0) process.exitCode = code;
  } else if (flag("--all") || key) {
    await runDispatchCommand(
      { key, all: flag("--all"), freshMinutes },
      {
        runner,
        findSource,
        requestGithub: (o) => requestGithubCrawl(o),
        enqueueAll: (mins) => enqueueAllEnabled("cli", mins),
        enqueueOne: (id) => enqueueCrawl(id, "cli"),
        log: (m) => console.log(m),
      },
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

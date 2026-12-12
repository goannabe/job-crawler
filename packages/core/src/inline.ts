import { getDb } from "./db";
import { createRunIfIdle, expireStaleRuns, processRawBatch, runFetch } from "./pipeline";
import { enabledProviderTypes, getCrawlSettings } from "./services/crawl-settings";
import { getUsage } from "./services/usage";
import { APP_CONFIG } from "./config";
import type { SourceType } from "./types";

type Log = (msg: string) => void;

export function inlineTrigger(vars: { GITHUB_ACTIONS?: string | undefined } = process.env): string {
  return vars.GITHUB_ACTIONS === "true" ? APP_CONFIG.crawl.githubTrigger : "cli-inline";
}

export interface InlineSource {
  id: number;
  key: string;
}

export interface InlineDeps {
  listEnabledSources: (log: Log) => Promise<InlineSource[]>;
  startRun: typeof createRunIfIdle;
  expireStale: () => Promise<number>;
  fetchSource: typeof runFetch;
  processBatch: typeof processRawBatch;
  log: Log;
}

export interface InlineResult {
  sourceKey: string;
  runId: number | null;
  outcome: "succeeded" | "failed" | "already_active";
  processed: number;
  skipped: number;
  error?: string;
}

export interface InlineSummary {
  results: InlineResult[];
  failed: number;
}

const defaultLog: Log = (m) => console.log(m);

export async function listEnabledSources(log: Log = defaultLog): Promise<InlineSource[]> {
  const settings = await getCrawlSettings();
  const usage = await getUsage(settings);
  const types: SourceType[] = enabledProviderTypes(settings).filter((t) => {
    if (usage[t].remaining > 0) return true;
    log(`${t}: daily limit of ${usage[t].limit} reached, not crawled`);
    return false;
  });
  return getDb().source.findMany({
    where: { type: { in: types } },
    select: { id: true, key: true },
    orderBy: { key: "asc" },
  });
}

function defaults(over: Partial<InlineDeps>): InlineDeps {
  return {
    listEnabledSources,
    startRun: createRunIfIdle,
    expireStale: () => expireStaleRuns(),
    fetchSource: runFetch,
    processBatch: processRawBatch,
    log: defaultLog,
    ...over,
  };
}

const inFlight = new Set<number>();

export function inFlightRunIds(): number[] {
  return [...inFlight];
}

export async function cancelInFlightRuns(
  mark: (ids: number[]) => Promise<unknown> = (ids) =>
    getDb().crawlRun.updateMany({
      where: { id: { in: ids }, status: { in: ["queued", "running"] } },
      data: { status: "failed", finishedAt: new Date(), error: "cancelled" },
    }),
): Promise<number[]> {
  const ids = inFlightRunIds();
  if (ids.length > 0) await mark(ids);
  return ids;
}

export interface CancelHooks {
  on: (signal: "SIGINT" | "SIGTERM", handler: () => void) => unknown;
  exit: (code: number) => void;
  cancel?: () => Promise<number[]>;
  log?: Log;
}

export function installCancelHandlers(hooks: CancelHooks): void {
  let handling = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    hooks.on(signal, () => {
      if (handling) {
        hooks.exit(1);
        return;
      }
      handling = true;
      (hooks.cancel ?? cancelInFlightRuns)()
        .then((ids) => hooks.log?.(`${signal} received, marked ${ids.length} run(s) as cancelled`))
        .catch((err: Error) =>
          hooks.log?.(`${signal} received, could not mark runs: ${err.message}`),
        )
        .finally(() => hooks.exit(1));
    });
  }
}

export async function crawlSourceInline(
  source: InlineSource,
  trigger: string,
  over: Partial<InlineDeps> = {},
): Promise<InlineResult> {
  const deps = defaults(over);
  await deps.expireStale();
  return runOne(source, trigger, deps);
}

async function runOne(
  source: InlineSource,
  trigger: string,
  deps: InlineDeps,
): Promise<InlineResult> {
  let runId: number | null = null;
  try {
    const started = await deps.startRun(source.id, trigger);
    runId = started.runId;
    if (!started.alreadyActive) inFlight.add(started.runId);
    if (started.alreadyActive) {
      deps.log(`${source.key}: run ${runId} is already queued or running, not started again`);
      return {
        sourceKey: source.key,
        runId,
        outcome: "already_active",
        processed: 0,
        skipped: 0,
      };
    }
    let processed = 0;
    let skipped = 0;
    const thisRun = runId;
    await deps.fetchSource(
      source.id,
      thisRun,
      async (rawIds) => {
        const r = await deps.processBatch(thisRun, rawIds, deps.log);
        processed += r.processed;
        skipped += r.skipped;
      },
      deps.log,
    );
    return { sourceKey: source.key, runId, outcome: "succeeded", processed, skipped };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    deps.log(`${source.key}: failed: ${message}`);
    return {
      sourceKey: source.key,
      runId,
      outcome: "failed",
      processed: 0,
      skipped: 0,
      error: message,
    };
  } finally {
    if (runId !== null) inFlight.delete(runId);
  }
}

export async function crawlAllInline(
  trigger: string,
  over: Partial<InlineDeps> = {},
): Promise<InlineSummary> {
  const deps = defaults(over);
  await deps.expireStale();
  const sources = await deps.listEnabledSources(deps.log);
  const results: InlineResult[] = [];
  for (const source of sources) results.push(await runOne(source, trigger, deps));
  return { results, failed: results.filter((r) => r.outcome === "failed").length };
}

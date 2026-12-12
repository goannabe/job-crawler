import {
  crawlAllInline,
  crawlSourceInline,
  inlineTrigger,
  type InlineResult,
  type InlineSource,
  type InlineSummary,
} from "@ujc/core/inline";

type Log = (msg: string) => void;

export interface InlineCommandDeps {
  findSource: (key: string) => Promise<InlineSource>;
  crawlAll: (trigger: string) => Promise<InlineSummary>;
  crawlOne: (source: InlineSource, trigger: string) => Promise<InlineResult>;
  trigger: () => string;
  log: Log;
}

const defaultDeps = (
  findSource: InlineCommandDeps["findSource"],
): Omit<InlineCommandDeps, "log"> => ({
  findSource,
  crawlAll: (t) => crawlAllInline(t),
  crawlOne: (s, t) => crawlSourceInline(s, t),
  trigger: () => inlineTrigger(),
});

export function withDefaults(
  findSource: InlineCommandDeps["findSource"],
  log: Log,
  over: Partial<InlineCommandDeps> = {},
): InlineCommandDeps {
  return { ...defaultDeps(findSource), log, ...over };
}

function describe(r: InlineResult): string {
  if (r.outcome === "succeeded")
    return `${r.sourceKey}: ok, ${r.processed} jobs upserted, ${r.skipped} skipped`;
  if (r.outcome === "already_active") return `${r.sourceKey}: already in flight, not started`;
  return `${r.sourceKey}: FAILED, ${r.error}`;
}

export async function runInlineCommand(
  opts: { key?: string; all: boolean },
  deps: InlineCommandDeps,
): Promise<number> {
  const trigger = deps.trigger();
  if (opts.all) {
    const summary = await deps.crawlAll(trigger);
    for (const r of summary.results) deps.log(describe(r));
    deps.log(
      `Inline crawl finished: ${summary.results.length - summary.failed} of ${summary.results.length} source(s) ok, ${summary.failed} failed.`,
    );
    return summary.failed > 0 ? 1 : 0;
  }
  const source = await deps.findSource(opts.key!);
  const r = await deps.crawlOne(source, trigger);
  deps.log(describe(r));
  return r.outcome === "failed" ? 1 : 0;
}

export const KNOWN_FLAGS = [
  "--list",
  "--all",
  "--reprocess",
  "--dry-run",
  "--inline",
  "--fresh-only",
];

export const USAGE =
  "Usage: npm run crawl -- [--list | --all [--fresh-only N | --inline] | <source-key> [--inline] | --reprocess [source-key] [--dry-run]]";

export interface ParsedArgs {
  flags: Set<string>;
  key: string | undefined;
  freshMinutes: number;
}

export function parseCrawlArgs(
  args: string[],
  runner: "queue" | "github",
): { ok: true; value: ParsedArgs } | { ok: false; error: string } {
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const unknown = args.filter((a) => a.startsWith("--") && !KNOWN_FLAGS.includes(a));
  if (unknown.length > 0)
    return { ok: false, error: `Unknown option: ${unknown.join(", ")}\n${USAGE}` };
  if (flags.has("--dry-run") && !flags.has("--reprocess"))
    return { ok: false, error: `--dry-run only works with --reprocess\n${USAGE}` };
  const freshIdx = args.indexOf("--fresh-only");
  const key = args.find((a, i) => !a.startsWith("--") && !(freshIdx >= 0 && i === freshIdx + 1));
  if (flags.has("--inline") && !flags.has("--all") && !key)
    return { ok: false, error: `--inline needs --all or a source key\n${USAGE}` };
  if (flags.has("--fresh-only") && (flags.has("--inline") || runner === "github"))
    return {
      ok: false,
      error: `--fresh-only only works with the queue runner and not with --inline\n${USAGE}`,
    };
  const minutes = freshIdx >= 0 ? Number(args[freshIdx + 1] ?? 60) : 0;
  return { ok: true, value: { flags, key, freshMinutes: Number.isFinite(minutes) ? minutes : 0 } };
}

export interface DispatchCommandDeps {
  runner: "queue" | "github";
  findSource: (key: string) => Promise<InlineSource>;
  requestGithub: (opts: { source?: string }) => Promise<{ message: string }>;
  enqueueAll: (freshMinutes: number) => Promise<{ alreadyActive: boolean }[]>;
  enqueueOne: (sourceId: number) => Promise<{ runId: number; alreadyActive: boolean }>;
  log: Log;
}

export async function runDispatchCommand(
  opts: { key?: string; all: boolean; freshMinutes: number },
  deps: DispatchCommandDeps,
): Promise<void> {
  if (opts.all) {
    if (deps.runner === "github") {
      deps.log((await deps.requestGithub({})).message);
      return;
    }
    const runs = await deps.enqueueAll(opts.freshMinutes);
    deps.log(
      `Queued ${runs.filter((r) => !r.alreadyActive).length} crawl(s); ${runs.filter((r) => r.alreadyActive).length} already in flight.`,
    );
    return;
  }
  const key = opts.key!;
  const source = await deps.findSource(key);
  if (deps.runner === "github") {
    deps.log((await deps.requestGithub({ source: key })).message);
    return;
  }
  const { runId, alreadyActive } = await deps.enqueueOne(source.id);
  deps.log(
    alreadyActive
      ? `Run ${runId} for ${key} is already in flight.`
      : `Queued run ${runId} for ${key}. Watch it on /runs.`,
  );
}

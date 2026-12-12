import { getDb } from "../db";
import { BadRequestError, ConflictError, ServiceUnavailableError } from "../errors";
import { APP_CONFIG } from "../config";
import { dispatchFetch } from "../pipeline";
import { withCrawlStartLock } from "./crawl-lock";
import { enabledProviderTypes, getCrawlSettings } from "./crawl-settings";
import { getUsage } from "./usage";
import type { SourceType } from "../types";

export interface ManualCrawlRun {
  runId: number;
  sourceKey: string;
}

export interface SkippedProvider {
  provider: SourceType;
  reason: "daily_limit_reached";
  resetsAt: Date;
}

async function failUndispatched(runIds: number[]) {
  await getDb().crawlRun.updateMany({
    where: { id: { in: runIds }, status: "queued" },
    data: { status: "failed", finishedAt: new Date(), error: "could not be queued" },
  });
}

export async function planManualCrawl(): Promise<{
  sources: { id: number; key: string }[];
  skipped: SkippedProvider[];
}> {
  const db = getDb();
  const settings = await getCrawlSettings();
  const enabled = enabledProviderTypes(settings);
  const sourceTypes = await db.source.findMany({
    where: { type: { in: enabled } },
    select: { type: true },
    distinct: ["type"],
  });
  const withSources = new Set(sourceTypes.map((s) => s.type));
  const usage = await getUsage(settings);
  const skipped: SkippedProvider[] = enabled
    .filter((t) => withSources.has(t) && usage[t].remaining <= 0)
    .map((t) => ({ provider: t, reason: "daily_limit_reached", resetsAt: usage[t].resetsAt }));
  const types = enabled.filter((t) => !skipped.some((k) => k.provider === t));
  const sources = await db.source.findMany({
    where: { type: { in: types } },
    select: { id: true, key: true },
    orderBy: { key: "asc" },
  });
  if (sources.length === 0 && skipped.length > 0)
    throw new ConflictError(
      "Every enabled provider has used its daily limit. Limits reset at 00:00 Europe/London.",
      "daily_limit_reached",
      skipped.map((k) => ({
        ...k,
        limit: usage[k.provider].limit,
        usedToday: usage[k.provider].usedToday,
      })),
    );
  if (sources.length === 0)
    throw new BadRequestError(
      "No sources belong to an enabled provider. Enable a provider in the crawl settings.",
      "no_providers_enabled",
    );
  return { sources, skipped };
}

export async function startManualCrawl(
  dispatch: typeof dispatchFetch = dispatchFetch,
): Promise<{ runs: ManualCrawlRun[]; skipped: SkippedProvider[] }> {
  const { sources, skipped } = await planManualCrawl();

  const created = await withCrawlStartLock(async (tx) => {
    const active = await tx.crawlRun.findFirst({
      where: {
        status: { in: ["queued", "running"] },
        createdAt: { gt: new Date(Date.now() - APP_CONFIG.crawl.staleRunMs) },
      },
      select: { id: true },
    });
    if (active)
      throw new ConflictError(
        `A crawl is already queued or running (run ${active.id}).`,
        "crawl_in_progress",
      );
    const rows: { runId: number; sourceId: number; sourceKey: string }[] = [];
    for (const s of sources) {
      const run = await tx.crawlRun.create({
        data: { sourceId: s.id, trigger: "manual" },
        select: { id: true },
      });
      rows.push({ runId: run.id, sourceId: s.id, sourceKey: s.key });
    }
    return rows;
  });

  const runs: ManualCrawlRun[] = [];
  for (const [i, r] of created.entries()) {
    try {
      await dispatch(r.sourceId, r.runId);
    } catch (err) {
      await failUndispatched(created.slice(i).map((u) => u.runId));
      console.error("could not queue the crawl:", (err as Error).message);
      throw new ServiceUnavailableError(
        "The crawl queue is unreachable (Redis). Try again in a moment.",
        "queue_unavailable",
      );
    }
    runs.push({ runId: r.runId, sourceKey: r.sourceKey });
  }
  return { runs, skipped };
}

import { getDb } from "../db";
import { BadRequestError, ConflictError } from "../errors";
import { APP_CONFIG } from "../config";
import { enqueueCrawl } from "../pipeline";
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

export async function startManualCrawl(
  enqueue: typeof enqueueCrawl = enqueueCrawl,
): Promise<{ runs: ManualCrawlRun[]; skipped: SkippedProvider[] }> {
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

  const active = await db.crawlRun.findFirst({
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

  const runs: ManualCrawlRun[] = [];
  for (const s of sources) {
    const { runId } = await enqueue(s.id, "manual");
    runs.push({ runId, sourceKey: s.key });
  }
  return { runs, skipped };
}

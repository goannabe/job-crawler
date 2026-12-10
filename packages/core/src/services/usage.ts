import { APP_CONFIG } from "../config";
import { getDb, Prisma, type PrismaClient } from "../db";
import { SOURCE_TYPES, type SourceType } from "../types";
import { getCrawlSettings, type CrawlSettings } from "./crawl-settings";

const TZ = APP_CONFIG.crawl.scheduleTimezone;
const LOCK_NAMESPACE = 7421;

const dateParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

function partsAt(at: Date) {
  const get = (type: string) =>
    Number(dateParts.formatToParts(at).find((p) => p.type === type)!.value);
  return {
    y: get("year"),
    m: get("month"),
    d: get("day"),
    h: get("hour"),
    mi: get("minute"),
    s: get("second"),
  };
}

function offsetMs(at: Date): number {
  const p = partsAt(at);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(at.getTime() / 1000) * 1000;
}

export function londonDayStart(now: Date): Date {
  const { y, m, d } = partsAt(now);
  const midnightUtc = Date.UTC(y, m - 1, d);
  const first = midnightUtc - offsetMs(new Date(midnightUtc));
  const second = midnightUtc - offsetMs(new Date(first));
  return new Date(second);
}

export function londonNextDayStart(now: Date): Date {
  return londonDayStart(new Date(londonDayStart(now).getTime() + 36 * 3_600_000));
}

export interface ProviderUsage {
  usedToday: number;
  limit: number;
  remaining: number;
  resetsAt: Date;
}

export type UsageByProvider = Record<SourceType, ProviderUsage>;

export function remainingAllowance(limit: number, used: number): number {
  return Math.max(0, limit - used);
}

type Db = PrismaClient | Prisma.TransactionClient;

export async function usedToday(db: Db, type: SourceType, now: Date = new Date()): Promise<number> {
  const dayStart = londonDayStart(now);
  const rows = await db.$queryRaw<{ used: number }[]>`
    SELECT coalesce(sum(r.fetched), 0)::int AS used
    FROM crawl_runs r
    JOIN sources s ON s.id = r.source_id
    WHERE s.type = ${type}::source_type
      AND coalesce(r.started_at, r.created_at) >= ${dayStart}`;
  return rows[0]?.used ?? 0;
}

export async function getUsage(
  settings?: CrawlSettings,
  now: Date = new Date(),
): Promise<UsageByProvider> {
  const s = settings ?? (await getCrawlSettings());
  const db = getDb();
  const resetsAt = londonNextDayStart(now);
  const entries = await Promise.all(
    SOURCE_TYPES.map(async (type) => {
      const used = await usedToday(db, type, now);
      const limit = s.limits.dailyMaxPerProvider[type];
      return [
        type,
        { usedToday: used, limit, remaining: remainingAllowance(limit, used), resetsAt },
      ] as const;
    }),
  );
  return Object.fromEntries(entries) as UsageByProvider;
}

function limitFor(
  row: {
    dailyMaxReed: number;
    dailyMaxGreenhouse: number;
    dailyMaxLever: number;
    dailyMaxJsonld: number;
    dailyMaxApify: number;
  },
  type: SourceType,
): number {
  return {
    reed: row.dailyMaxReed,
    greenhouse: row.dailyMaxGreenhouse,
    lever: row.dailyMaxLever,
    jsonld: row.dailyMaxJsonld,
    apify: row.dailyMaxApify,
  }[type];
}

export async function remainingToday(type: SourceType, now: Date = new Date()): Promise<number> {
  const db = getDb();
  const row = await db.crawlSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  return remainingAllowance(limitFor(row, type), await usedToday(db, type, now));
}

export async function claimAllowance(
  runId: number,
  type: SourceType,
  wanted: number,
  now: Date = new Date(),
): Promise<number> {
  const lockKey = SOURCE_TYPES.indexOf(type);
  return getDb().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}::int, ${lockKey}::int)`;
    const row = await tx.crawlSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });
    const remaining = remainingAllowance(limitFor(row, type), await usedToday(tx, type, now));
    const claimed = Math.min(Math.max(0, wanted), remaining);
    if (claimed > 0)
      await tx.crawlRun.update({ where: { id: runId }, data: { fetched: { increment: claimed } } });
    return claimed;
  });
}

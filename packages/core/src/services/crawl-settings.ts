import { z } from "zod";
import { APP_CONFIG } from "../config";
import { normalizeCron, validateCron } from "../cron";
import { isUkSearchLocation } from "../normalize/uk-policy";
import { getDb, type CrawlSettings as CrawlSettingsRow, type Prisma } from "../db";
import { SCHEDULE_TIMEZONE, syncSchedule, type SchedulerQueue } from "../schedule";
import { SOURCE_TYPES, type SourceType } from "../types";

export const PROVIDER_KEYS = SOURCE_TYPES;

const ceiling = APP_CONFIG.crawl.dailyMaxPerProviderCeiling;

const dailyMaxShape = Object.fromEntries(
  PROVIDER_KEYS.map((k) => [
    k,
    z
      .number()
      .int()
      .min(1)
      .max(ceiling, `Daily limit for ${k} cannot exceed ${ceiling} (fixed limit set in config.ts)`),
  ]),
) as Record<SourceType, z.ZodNumber>;

const cronSchema = z
  .string()
  .transform(normalizeCron)
  .superRefine((value, ctx) => {
    const problem = validateCron(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

const trimmedOrNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

const searchShape = {
  keywords: z.string().trim().max(200),
  location: trimmedOrNull(100).refine((v) => v === null || isUkSearchLocation(v), {
    message: "Location must be a UK place. Leave it blank to search the whole UK.",
  }),
  distanceMiles: z.number().int().min(1).max(200).nullable(),
  postedWithinDays: z.number().int().min(1).max(365).nullable(),
};

const providersShape = Object.fromEntries(PROVIDER_KEYS.map((k) => [k, z.boolean()])) as Record<
  SourceType,
  z.ZodBoolean
>;

export const crawlSettingsSchema = z.object({
  search: z.object(searchShape),
  limits: z.object({ dailyMaxPerProvider: z.object(dailyMaxShape) }),
  schedule: z.object({
    enabled: z.boolean(),
    cron: z.string(),
    timezone: z.literal(SCHEDULE_TIMEZONE),
  }),
  providers: z.object(providersShape),
  updatedAt: z.date(),
});

export type CrawlSettings = z.infer<typeof crawlSettingsSchema>;

export const crawlSettingsPatchSchema = z
  .strictObject({
    search: z.strictObject(searchShape).partial().optional(),
    limits: z
      .strictObject({ dailyMaxPerProvider: z.strictObject(dailyMaxShape).partial().optional() })
      .partial()
      .optional(),
    schedule: z.strictObject({ enabled: z.boolean(), cron: cronSchema }).partial().optional(),
    providers: z.strictObject(providersShape).partial().optional(),
  })
  .refine((v) => Object.values(v).some((section) => section && Object.keys(section).length > 0), {
    message: "Provide at least one setting to change",
  });

export type CrawlSettingsPatch = z.infer<typeof crawlSettingsPatchSchema>;

export function rowToSettings(row: CrawlSettingsRow): CrawlSettings {
  return {
    search: {
      keywords: row.searchKeywords,
      location: row.searchLocation,
      distanceMiles: row.searchDistanceMiles,
      postedWithinDays: row.searchPostedWithinDays,
    },
    limits: {
      dailyMaxPerProvider: {
        reed: row.dailyMaxReed,
        greenhouse: row.dailyMaxGreenhouse,
        lever: row.dailyMaxLever,
        jsonld: row.dailyMaxJsonld,
        apify: row.dailyMaxApify,
      },
    },
    schedule: { enabled: row.scheduleEnabled, cron: row.scheduleCron, timezone: SCHEDULE_TIMEZONE },
    providers: {
      reed: row.providerReed,
      greenhouse: row.providerGreenhouse,
      lever: row.providerLever,
      jsonld: row.providerJsonld,
      apify: row.providerApify,
    },
    updatedAt: row.updatedAt,
  };
}

export function patchToRowUpdate(patch: CrawlSettingsPatch): Prisma.CrawlSettingsUpdateInput {
  const { search, limits, schedule, providers } = patch;
  return {
    searchKeywords: search?.keywords,
    searchLocation: search?.location,
    searchDistanceMiles: search?.distanceMiles,
    searchPostedWithinDays: search?.postedWithinDays,
    dailyMaxReed: limits?.dailyMaxPerProvider?.reed,
    dailyMaxGreenhouse: limits?.dailyMaxPerProvider?.greenhouse,
    dailyMaxLever: limits?.dailyMaxPerProvider?.lever,
    dailyMaxJsonld: limits?.dailyMaxPerProvider?.jsonld,
    dailyMaxApify: limits?.dailyMaxPerProvider?.apify,
    scheduleEnabled: schedule?.enabled,
    scheduleCron: schedule?.cron,
    providerReed: providers?.reed,
    providerGreenhouse: providers?.greenhouse,
    providerLever: providers?.lever,
    providerJsonld: providers?.jsonld,
    providerApify: providers?.apify,
    updatedAt: new Date(),
  };
}

export function enabledProviderTypes(settings: CrawlSettings): SourceType[] {
  return PROVIDER_KEYS.filter((k) => settings.providers[k]);
}

async function loadRow(): Promise<CrawlSettingsRow> {
  const db = getDb();
  const existing = await db.crawlSettings.findUnique({ where: { id: 1 } });
  return existing ?? db.crawlSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

export async function getCrawlSettings(): Promise<CrawlSettings> {
  return rowToSettings(await loadRow());
}

export type ScheduleSyncStatus = "ok" | "pending";

export type CrawlSettingsUpdate = CrawlSettings & { scheduleSync: ScheduleSyncStatus };

export async function updateCrawlSettings(
  patch: CrawlSettingsPatch,
  queue?: SchedulerQueue,
): Promise<CrawlSettingsUpdate> {
  await loadRow();
  const row = await getDb().crawlSettings.update({
    where: { id: 1 },
    data: patchToRowUpdate(patch),
  });
  const settings = rowToSettings(row);
  let scheduleSync: ScheduleSyncStatus = "ok";
  if (patch.schedule) {
    try {
      await syncSchedule(settings.schedule, queue);
    } catch (err) {
      scheduleSync = "pending";
      console.error("crawl settings saved but the scheduler sync failed:", (err as Error).message);
    }
  }
  return { ...settings, scheduleSync };
}

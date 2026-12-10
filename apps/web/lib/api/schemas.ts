import {
  EMPLOYMENT_TYPES,
  REMOTE_TYPES,
  SALARY_PERIODS,
  SAVED_JOB_STATUSES,
  SOURCE_TYPES,
  USER_ROLES,
} from "@ujc/core";
import {
  crawlSettingsPatchSchema,
  crawlSettingsSchema,
  RUN_STATUSES,
  savedJobCreateSchema,
  savedJobPatchSchema,
} from "@ujc/core/services";
import { APP_CONFIG } from "@ujc/core/config";
import { z } from "zod";

const { defaultPageSize, maxPageSize } = APP_CONFIG.pagination;

const intParam = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const pagingQuery = {
  page: intParam(1, 100_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .default(defaultPageSize)
    .transform((v) => Math.min(v, maxPageSize))
    .meta({
      description: `Items per page. Values above ${maxPageSize} are capped at ${maxPageSize}.`,
    }),
};

export const jobsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .meta({ description: "Matches title, company or category" }),
  location: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .meta({ description: "Matches city, region or raw location" }),
  remote: z
    .enum(REMOTE_TYPES.filter((t) => t !== "unknown") as ["onsite", "hybrid", "remote"])
    .optional(),
  employmentType: z
    .enum(
      EMPLOYMENT_TYPES.filter((t) => t !== "unknown") as [
        "full_time",
        "part_time",
        "contract",
        "temporary",
        "internship",
      ],
    )
    .optional(),
  source: z
    .enum(SOURCE_TYPES)
    .optional()
    .meta({ description: "Only clusters found on this source type" }),
  salaryMin: intParam(1, 10_000_000)
    .optional()
    .meta({ description: "Minimum annual salary in GBP" }),
  postedWithinDays: intParam(1, 365).optional(),
  sort: z.enum(["newest", "salary"]).default("newest"),
  ...pagingQuery,
});

export const runsQuerySchema = z.object({
  status: z.enum(RUN_STATUSES).optional(),
  ...pagingQuery,
});

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

const clusterSource = z.object({
  type: z.enum(SOURCE_TYPES),
  name: z.string(),
  count: z.number().int().meta({ description: "Listings of this job on this source" }),
});

export const jobSearchResultSchema = z.object({
  clusterId: z.number().int(),
  jobId: z.number().int(),
  title: z.string(),
  company: z.string(),
  locationRaw: z.string().nullable(),
  city: z.string().nullable(),
  region: z.string().nullable(),
  remote: z.enum(REMOTE_TYPES),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  salaryMin: z.number().int().nullable(),
  salaryMax: z.number().int().nullable(),
  salaryPeriod: z.enum(SALARY_PERIODS).nullable(),
  salaryCurrency: z.string().nullable(),
  snippet: z.string().nullable(),
  postedAt: z.date().nullable(),
  listingCount: z.number().int().meta({
    description:
      "Total listings merged into this job. GET /api/v1/jobs/{clusterId} returns them all",
  }),
  sources: z.array(clusterSource),
});

const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  });

export const jobSearchPageSchema = pageOf(jobSearchResultSchema);

export const jobListingDetailSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  company: z.string(),
  locationRaw: z.string().nullable(),
  city: z.string().nullable(),
  region: z.string().nullable(),
  remote: z.enum(REMOTE_TYPES),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  salaryMin: z.number().int().nullable(),
  salaryMax: z.number().int().nullable(),
  salaryPeriod: z.enum(SALARY_PERIODS).nullable(),
  salaryCurrency: z.string().nullable(),
  salaryRaw: z.string().nullable(),
  description: z.string().nullable(),
  category: z.string().nullable(),
  url: z.string(),
  postedAt: z.date().nullable(),
  lastSeenAt: z.date(),
  sourceName: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
});

export const jobDetailSchema = z.object({
  clusterId: z.number().int(),
  dedupeKey: z.string(),
  jobs: z.array(jobListingDetailSchema),
});

export const statsSchema = z.object({
  jobs: z.number().int(),
  clusters: z.number().int(),
  duplicates: z.number().int(),
  sources: z.number().int(),
});

export const runSchema = z.object({
  id: z.number().int(),
  sourceName: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
  status: z.enum(RUN_STATUSES),
  trigger: z.string(),
  fetched: z.number().int(),
  newOrChanged: z.number().int(),
  processed: z.number().int(),
  skipped: z.number().int(),
  limitReached: z.boolean().meta({
    description: "True when the run stopped early because the provider's daily limit was reached",
  }),
  error: z.string().nullable(),
  createdAt: z.date(),
  startedAt: z.date().nullable(),
  finishedAt: z.date().nullable(),
});

export const runPageSchema = pageOf(runSchema);

export const crawlRunStartedSchema = z.object({
  runIds: z.array(z.number().int()),
  runs: z.array(z.object({ runId: z.number().int(), sourceKey: z.string() })),
  skipped: z.array(
    z.object({
      provider: z.enum(SOURCE_TYPES),
      reason: z.literal("daily_limit_reached"),
      resetsAt: z.date(),
    }),
  ),
});

export const providerUsageSchema = z.object({
  usedToday: z.number().int(),
  limit: z.number().int(),
  remaining: z.number().int(),
  resetsAt: z.date(),
});

export const crawlSettingsViewSchema = crawlSettingsSchema.extend({
  usage: z
    .object(
      Object.fromEntries(SOURCE_TYPES.map((t) => [t, providerUsageSchema])) as Record<
        (typeof SOURCE_TYPES)[number],
        typeof providerUsageSchema
      >,
    )
    .meta({
      description:
        "Read-only. Jobs fetched per provider since 00:00 Europe/London today (runs in progress count what they have fetched so far). Not accepted in PATCH",
    }),
  fixed: z
    .object({
      dailyMaxPerProviderCeiling: z.number().int(),
    })
    .meta({
      description:
        "Read-only limits set in the server's config.ts. They cannot be changed through the API; values above them are rejected with 400",
    }),
});

export const crawlSettingsUpdatedSchema = crawlSettingsViewSchema.extend({
  scheduleSync: z.enum(["ok", "pending"]).meta({
    description:
      "pending means the settings were saved but the scheduler could not be updated (Redis down); it is re-synced when the worker restarts or the schedule is saved again",
  }),
});

export function fixedSettings() {
  return { dailyMaxPerProviderCeiling: APP_CONFIG.crawl.dailyMaxPerProviderCeiling };
}

export { crawlSettingsPatchSchema, crawlSettingsSchema };

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role: z.enum(USER_ROLES),
});

export const savedJobsQuerySchema = z.object({
  status: z.enum(SAVED_JOB_STATUSES).optional(),
  ...pagingQuery,
});

export const savedJobSchema = z.object({
  id: z.number().int(),
  clusterId: z.number().int().nullable().meta({
    description: "Null once the job's cluster no longer exists; the snapshot fields remain",
  }),
  title: z.string(),
  company: z.string(),
  location: z.string().nullable(),
  status: z.enum(SAVED_JOB_STATUSES),
  notes: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const savedJobPageSchema = pageOf(savedJobSchema);

export { savedJobCreateSchema, savedJobPatchSchema };

import {
  EMPLOYMENT_TYPES,
  REMOTE_TYPES,
  ROLE_CATEGORIES,
  SALARY_PERIODS,
  SAVED_JOB_ORIGINS,
  SAVED_JOB_STATUSES,
  SOURCE_TYPES,
  USER_ROLES,
} from "@ujc/core";
import {
  billingCheckoutSchema,
  checkoutSessionIdSchema,
  crawlSettingsPatchSchema,
  crawlSettingsSchema,
  RUN_STATUSES,
  savedJobCreateSchema,
  savedJobManualSchema,
  savedJobPatchSchema,
  sourceVisibilityPatchSchema,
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
  category: z.enum(ROLE_CATEGORIES).optional().meta({
    description:
      "Only jobs with this role category. software_engineering is what developers do (software, DevOps, data and ML engineering, QA, security engineering, engineering leadership); other is everything else. A job is judged by its title",
  }),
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
  hidden: z.boolean().meta({
    description:
      "True when the source is hidden from the public site. Only ever true for admins, who see hidden sources; everyone else never receives them",
  }),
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
  roleCategory: z.enum(ROLE_CATEGORIES),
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
  hidden: z.boolean().meta({
    description:
      "True when this listing's source is hidden from the public site. Only ever true for admins",
  }),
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

export const sourceSummarySchema = z.object({
  id: z.number().int(),
  key: z.string(),
  name: z.string(),
  type: z.enum(SOURCE_TYPES),
  publicVisible: z.boolean().meta({
    description: "False when postings from this source are shown to admins only",
  }),
  lastCrawledAt: z.date().nullable(),
  jobCount: z.number().int(),
  lastRunStatus: z.string().nullable(),
  lastRunError: z.string().nullable(),
});

export const sourceListSchema = z.object({ data: z.array(sourceSummarySchema) });

export const sourceVisibilityResultSchema = z.object({
  key: z.string(),
  publicVisible: z.boolean(),
});

export { sourceVisibilityPatchSchema };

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
  note: z.string().nullable().meta({
    description:
      "Why the run did nothing, e.g. the Apify connector is not configured or the monthly credit guard refused it. The run still counts as succeeded",
  }),
  error: z.string().nullable(),
  createdAt: z.date(),
  startedAt: z.date().nullable(),
  finishedAt: z.date().nullable(),
});

export const runPageSchema = pageOf(runSchema);

export const crawlRunStartedSchema = z.object({
  runner: z.enum(["queue", "github"]).meta({
    description:
      "How the crawl was started. github: the workflow was requested, runIds and runs are empty and the runs appear on /runs within about a minute",
  }),
  message: z.string(),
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
  apifySpend: z
    .object({
      usedUsd: z.number().nullable().meta({
        description:
          "Estimated Apify spend this month in USD, from the Redis credit-guard counter. null when Redis is unreachable",
      }),
      budgetUsd: z.number(),
      month: z.string().meta({ description: "Month the counter covers, YYYY-MM in Europe/London" }),
    })
    .meta({
      description:
        "Read-only. Monthly Apify spend estimate against the fixed budget in config.ts. Not accepted in PATCH",
    }),
  apifyConfigured: z.boolean().meta({
    description:
      "Read-only. With crawlRunner queue: false when APIFY_TOKEN or APIFY_ACTOR_ID is missing or APIFY_PROFILE names an unknown profile, and the Apify provider then skips its runs. With crawlRunner github: always true, because the token lives in the GitHub Actions secrets and cannot be checked from the web app",
  }),
  crawlRunner: z.enum(["queue", "github"]).meta({
    description:
      "Read-only. queue: Crawl now enqueues jobs for the worker and the schedule is editable. github: Crawl now starts the GitHub Actions workflow and the schedule lives in the workflow file",
  }),
  workflowSchedule: z
    .object({ cron: z.string(), timezone: z.string(), file: z.string() })
    .nullable()
    .meta({
      description:
        "Read-only. Set when crawlRunner is github: the schedule that the workflow file runs on (cron in the given timezone). Changing schedule in PATCH is then rejected with 400 schedule_managed_by_workflow. null when crawlRunner is queue",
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
  url: z.string().nullable().meta({ description: "Link to the original posting, when known" }),
  salaryText: z.string().nullable(),
  appliedAt: z.string().nullable().meta({ description: "Date applied, YYYY-MM-DD" }),
  origin: z.enum(SAVED_JOB_ORIGINS).meta({
    description:
      "crawled: saved from a listing (details are read-only). manual: typed in by the user. imported: filled from a pasted link",
  }),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const importPreviewBodySchema = z.strictObject({
  url: z.string().trim().min(1).max(2000).meta({ description: "Link to a single job posting" }),
});

export const importPreviewResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    job: z.object({
      title: z.string(),
      company: z.string(),
      location: z.string().nullable(),
      url: z.string(),
      salaryText: z.string().nullable(),
      descriptionSnippet: z.string().nullable(),
    }),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.enum([
      "invalid_url",
      "unsupported_site",
      "blocked_url",
      "not_found",
      "timeout",
      "too_large",
      "unsupported_content",
      "multiple_jobs",
      "no_job_found",
      "fetch_failed",
    ]),
  }),
]);

export const savedJobPageSchema = pageOf(savedJobSchema);

export { billingCheckoutSchema, savedJobCreateSchema, savedJobManualSchema, savedJobPatchSchema };

export const billingQuerySchema = z.object({
  checkout_session: checkoutSessionIdSchema.optional().meta({
    description:
      "A test-mode Checkout Session id (cs_test_...). The response then says whether it is a paid session of yours",
  }),
});

export const billingUrlSchema = z.object({
  url: z.string().meta({ description: "Stripe-hosted page to redirect the browser to" }),
});

export const billingOverviewSchema = z.object({
  configured: z.boolean().meta({ description: "False when no test-mode Stripe key is set" }),
  supporter: z.boolean(),
  checkoutConfirmed: z.boolean().meta({
    description: "True when checkout_session is one of your paid sessions; false otherwise",
  }),
  canManage: z.boolean().meta({ description: "True once the account has a Stripe customer" }),
  subscription: z
    .object({
      status: z.string().meta({ description: "Stripe subscription status, for example active" }),
      supporter: z.boolean(),
      currentPeriodEnd: z.date().nullable(),
      cancelAtPeriodEnd: z.boolean(),
      canceledAt: z.date().nullable(),
      cancelAt: z
        .date()
        .nullable()
        .meta({ description: "Scheduled cancellation date, when one is set" }),
      priceLookupKey: z.string().nullable(),
    })
    .nullable(),
  payments: z.array(
    z.object({
      id: z.number().int(),
      kind: z.enum(["subscription", "one_off"]),
      amount: z.number().int().meta({ description: "Minor units (pence)" }),
      currency: z.string(),
      status: z.string().meta({ description: "paid, failed or pending" }),
      createdAt: z.date(),
    }),
  ),
});

export const stripeWebhookAckSchema = z.object({
  received: z.literal(true),
  duplicate: z.boolean().meta({ description: "True when this event id was already processed" }),
});

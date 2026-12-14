function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (typeof child === "object" && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

export const APP_CONFIG = deepFreeze({
  pagination: {
    pageSizeOptions: [20, 50, 100],
    defaultPageSize: 20,
    maxPageSize: 100,
  },
  crawl: {
    country: "GB",
    dailyMaxPerProviderCeiling: 1000,
    scheduleTimezone: "Europe/London",
    staleRunMs: 2 * 60 * 60 * 1000,
    workflowCron: "0 6 * * 1,4",
    workflowTimezone: "UTC",
    workflowFile: ".github/workflows/crawl.yml",
    githubApiBase: "https://api.github.com",
    githubTimeoutMs: 10_000,
    githubTrigger: "github-actions",
  },
  rateLimit: {
    windowMs: 60_000,
    read: 60,
    adminWrite: 10,
    userWrite: 60,
    webhook: 300,
    authSignIn: 10,
    authSignUp: 5,
    authSignInEmail: 10,
    authEmailWindowMs: 900_000,
    importPreview: 20,
    importPreviewWindowMs: 3_600_000,
    redisTimeoutMs: 1_000,
    redisRetryMs: 30_000,
  },
  http: {
    timeoutMs: 20_000,
    maxRetries: 3,
    maxBackoffMs: 30_000,
    throttleRedisTimeoutMs: 1_000,
    throttleRedisRetryMs: 30_000,
  },
  apify: {
    costPerResultUsd: 0.002,
    costPerRunUsd: 0.005,
    monthlyBudgetUsd: 4.0,
    budgetMarginNote:
      "Apify's free plan gives $5 of credit per month. The guard stops at $4.00 so the estimate can be off by up to $1.00 (about 500 results) before the real credit runs out. The run cost of $0.005 is a deliberate overestimate: the start event is $0.00005 per GB on the free tier and with a minimum of one event, so a 512 MB run costs about $0.00005.",
    spendKeyPrefix: "ujc:apify:spend:",
    spendKeyTtlSeconds: 40 * 24 * 60 * 60,
    apiBase: "https://api.apify.com/v2",
    waitSliceSeconds: 30,
    startMemoryMbytes: 512,
    pollIntervalMs: 2_000,
    pollRetries: 3,
    pollRetryBackoffMs: 1_000,
    datasetTimeoutMs: 60_000,
    maxRunSeconds: 600,
    window: { past24HoursMaxMs: 24 * 60 * 60 * 1000, pastWeekMaxMs: 7 * 24 * 60 * 60 * 1000 },
  },
} as const);

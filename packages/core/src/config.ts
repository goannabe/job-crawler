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
  },
  rateLimit: {
    windowMs: 60_000,
    read: 60,
    adminWrite: 10,
    userWrite: 60,
    webhook: 300,
  },
  http: {
    timeoutMs: 20_000,
    maxRetries: 3,
    maxBackoffMs: 30_000,
  },
} as const);

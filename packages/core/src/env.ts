import { z } from "zod";
import { loadRootEnv } from "./load-env";

const optionalSecret = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  DATABASE_URL: z.string().default("postgres://ujc:ujc@localhost:5434/ujc"),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  ADZUNA_APP_ID: optionalSecret,
  ADZUNA_APP_KEY: optionalSecret,
  REED_API_KEY: optionalSecret,

  CRAWLER_USER_AGENT: z
    .string()
    .default("UKJobCrawler/0.1 (+https://github.com/your-username/uk-job-crawler)"),
  CRAWLER_MIN_DELAY_MS: z.coerce.number().int().nonnegative().default(1000),
  CRAWL_INTERVAL_MINUTES: z.coerce.number().int().positive().default(360),
  ENABLE_SCHEDULER: z
    .string()
    .default("true")
    .transform((v) => v.toLowerCase() !== "false"),
  JOB_FRESHNESS_DAYS: z.coerce.number().int().positive().default(30),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated environment, parsed once on first use. Loads the root `.env` automatically. */
export function env(): Env {
  if (!cached) loadRootEnv();
  cached ??= schema.parse(process.env);
  return cached;
}

import { z } from "zod";
import { loadRootEnv } from "./load-env";

const optionalSecret = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const schema = z.object({
  DATABASE_URL: z.string().default("postgres://ujc:ujc@localhost:5434/ujc"),
  DIRECT_DATABASE_URL: optionalSecret,
  REDIS_URL: z.string().default("redis://localhost:6379"),

  CRAWL_RUNNER: z.preprocess(blankToUndefined, z.enum(["queue", "github"]).default("queue")),
  GITHUB_DISPATCH_TOKEN: optionalSecret,
  GITHUB_REPOSITORY: optionalSecret,
  GITHUB_CRAWL_WORKFLOW: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1).default("crawl.yml"),
  ),
  GITHUB_CRAWL_REF: z.preprocess(blankToUndefined, z.string().trim().min(1).default("main")),

  REED_API_KEY: optionalSecret,
  APIFY_TOKEN: optionalSecret,
  APIFY_ACTOR_ID: optionalSecret,
  APIFY_PROFILE: z.preprocess(blankToUndefined, z.string().trim().min(1).default("jobs-default")),

  BETTER_AUTH_SECRET: optionalSecret,
  BETTER_AUTH_URL: z.string().trim().min(1).default("http://localhost:3000"),
  GOOGLE_CLIENT_ID: optionalSecret,
  GOOGLE_CLIENT_SECRET: optionalSecret,
  ADMIN_EMAILS: z.string().default(""),

  STRIPE_SECRET_KEY: optionalSecret,
  STRIPE_WEBHOOK_SECRET: optionalSecret,

  CRAWLER_USER_AGENT: z
    .string()
    .default("UKJobCrawler/0.1 (+https://github.com/your-username/uk-job-crawler)"),
  CRAWLER_MIN_DELAY_MS: z.coerce.number().int().nonnegative().default(1000),
  JOB_FRESHNESS_DAYS: z.coerce.number().int().positive().default(30),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function parseEnv(raw: Record<string, string | undefined>): Env {
  return schema.parse(raw);
}

export function resetEnvCache(): void {
  cached = undefined;
}

export function env(): Env {
  if (!cached) loadRootEnv();
  cached ??= parseEnv(process.env);
  return cached;
}

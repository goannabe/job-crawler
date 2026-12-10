import { z } from "zod";
import { APP_CONFIG } from "../config";
import type { CrawlSettings } from "../services/crawl-settings";
import type { SourceAdapter } from "./types";

const configSchema = z.object({
  keywords: z.string().default(""),
  locationName: z.string().optional(),
  distanceFromLocation: z.number().int().positive().optional(),
  maxResults: z.number().int().min(1).max(5000).optional(),
});
type Config = z.infer<typeof configSchema>;

interface ReedJob {
  jobId: number;
  employerName?: string;
  jobTitle: string;
  locationName?: string;
  minimumSalary?: number | null;
  maximumSalary?: number | null;
  currency?: string | null;
  expirationDate?: string;
  date?: string;
  jobDescription?: string;
  jobUrl: string;
}

interface ReedResponse {
  results: ReedJob[];
  totalResults: number;
}

const PAGE = 100;

export interface ReedSearchPlan {
  keywords: string;
  locationName?: string;
  distanceFromLocation?: number;
  maxResults: number;
  postedWithinDays?: number;
}

export function buildReedSearchPlan(
  config: Config,
  settings: CrawlSettings,
  budget: number,
): ReedSearchPlan {
  const { keywords, location, distanceMiles, postedWithinDays } = settings.search;
  return {
    keywords,
    locationName: location ?? undefined,
    distanceFromLocation: location && distanceMiles ? distanceMiles : undefined,
    maxResults: Math.min(
      config.maxResults ?? Infinity,
      budget,
      APP_CONFIG.crawl.dailyMaxPerProviderCeiling,
    ),
    postedWithinDays: postedWithinDays ?? undefined,
  };
}

export function buildReedPageParams(plan: ReedSearchPlan, skip: number): URLSearchParams {
  const params = new URLSearchParams({
    resultsToTake: String(Math.min(PAGE, plan.maxResults - skip)),
    resultsToSkip: String(skip),
  });
  if (plan.keywords) params.set("keywords", plan.keywords);
  if (plan.locationName) params.set("locationName", plan.locationName);
  if (plan.distanceFromLocation)
    params.set("distanceFromLocation", String(plan.distanceFromLocation));
  return params;
}

export function isWithinDays(date: Date | null, days: number | undefined, now = new Date()) {
  if (!days) return true;
  if (!date) return false;
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return date.getTime() >= startOfToday - days * 86_400_000;
}

function parseUkDate(s?: string): Date | null {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))) : null;
}

export const reedAdapter: SourceAdapter<Config> = {
  type: "reed",
  label: "Reed API",
  description: "Large UK job board. Free API key from reed.co.uk/developers.",
  requiredEnv: ["REED_API_KEY"],
  ukBoard: true,
  configSchema,
  exampleConfig: { keywords: "" },

  async *crawl(config, { http, env, log, settings, budget, markLimitReached }) {
    const auth = `Basic ${Buffer.from(`${env.REED_API_KEY}:`).toString("base64")}`;
    const plan = buildReedSearchPlan(config, settings, budget);
    let total = 0;
    for (let skip = 0; skip < plan.maxResults; skip += PAGE) {
      const params = buildReedPageParams(plan, skip);
      const data = await http.getJson<ReedResponse>(
        `https://www.reed.co.uk/api/1.0/search?${params}`,
        { headers: { authorization: auth } },
      );
      log(`reed skip=${skip}: ${data.results.length} results (total ${data.totalResults})`);
      total = data.totalResults;
      if (data.results.length === 0) break;
      const kept = data.results.filter((r) =>
        isWithinDays(parseUkDate(r.date), plan.postedWithinDays),
      );
      if (kept.length) yield kept.map((r) => ({ sourceJobId: String(r.jobId), payload: r }));
      if (data.results.length < PAGE) break;
    }
    if (budget < (config.maxResults ?? Infinity) && total > plan.maxResults) markLimitReached();
  },

  toDraft(payload) {
    const r = payload as ReedJob;
    return {
      sourceJobId: String(r.jobId),
      url: r.jobUrl,
      title: r.jobTitle,
      company: r.employerName ?? "Unknown",
      locationRaw: r.locationName ?? null,
      salary: {
        min: r.minimumSalary,
        max: r.maximumSalary,
        currency: r.currency || "GBP",
        period: null,
      },
      descriptionHtml: r.jobDescription ?? null,
      postedAt: parseUkDate(r.date),
      expiresAt: parseUkDate(r.expirationDate),
    };
  },
};

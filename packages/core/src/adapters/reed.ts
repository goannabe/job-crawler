import { z } from "zod";
import type { SourceAdapter } from "./types";

const configSchema = z.object({
  keywords: z.string().default(""),
  locationName: z.string().optional(),
  distanceFromLocation: z.number().int().positive().optional(),
  /** Stop after this many results (Reed returns 100 per page). */
  maxResults: z.number().int().min(1).max(5000).default(500),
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

/** Reed dates are "dd/mm/yyyy". */
function parseUkDate(s?: string): Date | null {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))) : null;
}

export const reedAdapter: SourceAdapter<Config> = {
  type: "reed",
  label: "Reed API",
  description: "Large UK job board. Free API key from reed.co.uk/developers.",
  requiredEnv: ["REED_API_KEY"],
  configSchema,
  exampleConfig: { keywords: "software engineer", maxResults: 500 },

  async *crawl(config, { http, env, log }) {
    // Reed uses HTTP Basic auth: API key as username, empty password.
    const auth = `Basic ${Buffer.from(`${env.REED_API_KEY}:`).toString("base64")}`;
    for (let skip = 0; skip < config.maxResults; skip += PAGE) {
      const params = new URLSearchParams({
        resultsToTake: String(Math.min(PAGE, config.maxResults - skip)),
        resultsToSkip: String(skip),
      });
      if (config.keywords) params.set("keywords", config.keywords);
      if (config.locationName) params.set("locationName", config.locationName);
      if (config.distanceFromLocation)
        params.set("distanceFromLocation", String(config.distanceFromLocation));

      const data = await http.getJson<ReedResponse>(
        `https://www.reed.co.uk/api/1.0/search?${params}`,
        {
          headers: { authorization: auth },
        },
      );
      log(`reed skip=${skip}: ${data.results.length} results (total ${data.totalResults})`);
      if (data.results.length === 0) break;
      yield data.results.map((r) => ({ sourceJobId: String(r.jobId), payload: r }));
      if (data.results.length < PAGE) break;
    }
  },

  toDraft(payload) {
    const r = payload as ReedJob;
    return {
      sourceJobId: String(r.jobId),
      url: r.jobUrl,
      title: r.jobTitle,
      company: r.employerName ?? "Unknown",
      locationRaw: r.locationName ?? null,
      // Reed mixes annual and day rates without saying which; the normaliser infers the period.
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

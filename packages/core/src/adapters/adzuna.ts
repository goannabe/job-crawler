import { z } from "zod";
import type { SourceAdapter } from "./types";

const configSchema = z.object({
  /** Keywords, e.g. "software engineer". Empty = all jobs. */
  what: z.string().default(""),
  /** Optional location filter, e.g. "london". */
  where: z.string().optional(),
  /** Adzuna category tag, e.g. "it-jobs". */
  category: z.string().optional(),
  maxDaysOld: z.number().int().positive().default(7),
  maxPages: z.number().int().min(1).max(100).default(5),
  resultsPerPage: z.number().int().min(1).max(50).default(50),
});
type Config = z.infer<typeof configSchema>;

interface AdzunaJob {
  id: string;
  title: string;
  description?: string;
  redirect_url: string;
  created?: string;
  adref?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  category?: { label?: string };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_time?: string;
  contract_type?: string;
}

interface AdzunaResponse {
  results: AdzunaJob[];
  count: number;
}

export const adzunaAdapter: SourceAdapter<Config> = {
  type: "adzuna",
  label: "Adzuna API",
  description: "UK job search aggregator. Free API key from developer.adzuna.com.",
  requiredEnv: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"],
  configSchema,
  exampleConfig: { what: "software engineer", maxDaysOld: 7, maxPages: 5, resultsPerPage: 50 },

  async *crawl(config, { http, env, log }) {
    for (let page = 1; page <= config.maxPages; page++) {
      const params = new URLSearchParams({
        app_id: env.ADZUNA_APP_ID!,
        app_key: env.ADZUNA_APP_KEY!,
        results_per_page: String(config.resultsPerPage),
        max_days_old: String(config.maxDaysOld),
        sort_by: "date",
      });
      if (config.what) params.set("what", config.what);
      if (config.where) params.set("where", config.where);
      if (config.category) params.set("category", config.category);

      const data = await http.getJson<AdzunaResponse>(
        `https://api.adzuna.com/v1/api/jobs/gb/search/${page}?${params}`,
      );
      log(`adzuna page ${page}: ${data.results.length} results (total ${data.count})`);
      if (data.results.length === 0) break;

      yield data.results.map((r) => {
        // adref/redirect_url carry per-request tracking tokens; exclude them from the change hash.
        const { adref: _adref, redirect_url: _url, ...stable } = r;
        return { sourceJobId: String(r.id), payload: r, hashInput: stable };
      });
      if (data.results.length < config.resultsPerPage) break;
    }
  },

  toDraft(payload) {
    const r = payload as AdzunaJob;
    const predicted = String(r.salary_is_predicted ?? "0") === "1";
    return {
      sourceJobId: String(r.id),
      url: r.redirect_url,
      title: r.title,
      company: r.company?.display_name ?? "Unknown",
      locationRaw: r.location?.display_name ?? null,
      locationHints: r.location?.area?.slice(1) ?? [],
      employmentRaw: [r.contract_type, r.contract_time].filter(Boolean).join(" ") || null,
      // Adzuna estimates salaries when the ad has none — don't present a guess as fact.
      salary: predicted
        ? null
        : { min: r.salary_min, max: r.salary_max, currency: "GBP", period: null },
      descriptionHtml: r.description ?? null,
      category: r.category?.label ?? null,
      postedAt: r.created ? new Date(r.created) : null,
    };
  },
};

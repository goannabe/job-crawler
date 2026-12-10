import { z } from "zod";
import { htmlToText } from "../normalize/text";
import type { RemoteType, SalaryPeriod } from "../types";
import { chunk, type SourceAdapter } from "./types";

const configSchema = z.object({
  site: z.string().min(1),
  companyName: z.string().optional(),
  instance: z.enum(["global", "eu"]).default("global"),
});
type Config = z.infer<typeof configSchema>;

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number;
  country?: string;
  workplaceType?: string;
  categories?: {
    location?: string;
    allLocations?: string[];
    commitment?: string;
    team?: string;
    department?: string;
  };
  descriptionPlain?: string;
  lists?: { text?: string; content?: string }[];
  additionalPlain?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
}

function intervalToPeriod(interval?: string): SalaryPeriod | null {
  if (!interval) return null;
  if (interval.includes("year")) return "year";
  if (interval.includes("month")) return "month";
  if (interval.includes("day")) return "day";
  if (interval.includes("hour")) return "hour";
  return null;
}

function workplace(w?: string): RemoteType | null {
  return w === "remote" || w === "hybrid" || w === "onsite" ? w : null;
}

export const leverAdapter: SourceAdapter<Config> = {
  type: "lever",
  label: "Lever job board",
  description: "Public JSON postings API used by many companies. No key needed.",
  requiredEnv: [],
  ukBoard: false,
  configSchema,
  exampleConfig: {
    site: "octoenergy",
    companyName: "Octopus Energy",
    instance: "global",
  },

  async *crawl(config, { http, log }) {
    const host = config.instance === "eu" ? "api.eu.lever.co" : "api.lever.co";
    const postings = await http.getJson<LeverPosting[]>(
      `https://${host}/v0/postings/${encodeURIComponent(config.site)}?mode=json`,
    );
    log(`lever ${config.site}: ${postings.length} postings`);
    for (const batch of chunk(postings, 100)) {
      yield batch.map((p) => ({ sourceJobId: p.id, payload: p }));
    }
  },

  toDraft(payload, config) {
    const p = payload as LeverPosting;
    const location = p.categories?.location ?? null;
    const all = p.categories?.allLocations ?? [];

    const lists = (p.lists ?? []).map(
      (l) => `${l.text ?? ""}\n${l.content ? htmlToText(`<ul>${l.content}</ul>`) : ""}`,
    );
    const descriptionText = [p.descriptionPlain, ...lists, p.additionalPlain]
      .filter(Boolean)
      .join("\n\n");

    return {
      sourceJobId: p.id,
      url: p.hostedUrl,
      title: p.text,
      company: config.companyName ?? config.site,
      locationRaw: location,
      locationHints: all.filter((l) => l !== location),
      countryCode: p.country ?? null,
      remote: workplace(p.workplaceType),
      employmentRaw: p.categories?.commitment ?? null,
      salary: p.salaryRange
        ? {
            min: p.salaryRange.min,
            max: p.salaryRange.max,
            currency: p.salaryRange.currency,
            period: intervalToPeriod(p.salaryRange.interval),
          }
        : null,
      descriptionText: descriptionText || null,
      category: p.categories?.team ?? p.categories?.department ?? null,
      postedAt: p.createdAt ? new Date(p.createdAt) : null,
    };
  },
};

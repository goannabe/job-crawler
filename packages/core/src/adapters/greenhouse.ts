import { z } from "zod";
import { decodeEntities } from "../normalize/text";
import { isUkLocation } from "../normalize/location";
import { chunk, type SourceAdapter } from "./types";

const configSchema = z.object({
  /** The company's board token: boards.greenhouse.io/{boardToken} */
  boardToken: z.string().min(1),
  companyName: z.string().optional(),
  ukOnly: z.boolean().default(true),
});
type Config = z.infer<typeof configSchema>;

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  company_name?: string;
  location?: { name?: string };
  offices?: { name?: string }[];
  departments?: { name?: string }[];
  content?: string;
}

export const greenhouseAdapter: SourceAdapter<Config> = {
  type: "greenhouse",
  label: "Greenhouse job board",
  description: "Public JSON job board used by many companies. No key needed.",
  requiredEnv: [],
  configSchema,
  exampleConfig: { boardToken: "monzo", companyName: "Monzo", ukOnly: true },

  async *crawl(config, { http, log }) {
    const data = await http.getJson<{ jobs: GreenhouseJob[] }>(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(config.boardToken)}/jobs?content=true`,
    );
    log(`greenhouse ${config.boardToken}: ${data.jobs.length} jobs`);
    for (const batch of chunk(data.jobs, 100)) {
      yield batch.map((j) => ({ sourceJobId: String(j.id), payload: j }));
    }
  },

  toDraft(payload, config) {
    const j = payload as GreenhouseJob;
    const location = j.location?.name ?? null;
    const offices = (j.offices ?? []).map((o) => o.name).filter((n): n is string => !!n);
    // The job's own location decides; offices (which can include parent offices like "London")
    // are only a fallback when the location is blank.
    if (config.ukOnly && !(location ? isUkLocation(location) : isUkLocation(null, offices)))
      return null;
    return {
      sourceJobId: String(j.id),
      url: j.absolute_url,
      title: j.title,
      company: config.companyName ?? j.company_name ?? config.boardToken,
      locationRaw: location,
      locationHints: location ? [] : offices,
      // Greenhouse HTML-escapes the HTML in `content`.
      descriptionHtml: j.content ? decodeEntities(j.content) : null,
      category: j.departments?.[0]?.name ?? null,
      postedAt: j.first_published
        ? new Date(j.first_published)
        : j.updated_at
          ? new Date(j.updated_at)
          : null,
    };
  },
};

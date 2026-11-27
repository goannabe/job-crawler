import * as cheerio from "cheerio";
import { z } from "zod";
import { RobotsDisallowedError } from "../http";
import { isUkLocation } from "../normalize/location";
import { sha1 } from "../normalize/text";
import type { RemoteType, SalaryPeriod } from "../types";
import type { SourceAdapter } from "./types";

/**
 * Generic crawler for company career pages that embed schema.org/JobPosting JSON-LD
 * (most sites do, because Google for Jobs requires it). Checks robots.txt before every page.
 */
const configSchema = z.object({
  startUrls: z.array(z.url()).min(1),
  companyName: z.string().optional(),
  /** Follow same-site links from the start pages that look like job pages (one level deep). */
  followLinks: z.boolean().default(true),
  linkPattern: z.string().default("job|career|vacanc|position|opening|role"),
  maxPages: z.number().int().min(1).max(500).default(50),
  ukOnly: z.boolean().default(true),
});
type Config = z.infer<typeof configSchema>;

type Json = Record<string, unknown>;
interface Payload {
  pageUrl: string;
  posting: Json;
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  return v == null ? [] : Array.isArray(v) ? v : [v];
}

function str(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  return null;
}

/** Finds every JobPosting object in a page's JSON-LD blocks (handles arrays and @graph). */
export function extractJobPostings(html: string): Json[] {
  const $ = cheerio.load(html);
  const found: Json[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const obj = node as Json;
    if (asArray(obj["@type"] as string | string[]).includes("JobPosting")) found.push(obj);
    if (obj["@graph"]) visit(obj["@graph"]);
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).text()));
    } catch {
      /* invalid JSON-LD is common; ignore */
    }
  });
  return found;
}

function locationText(posting: Json): { text: string | null; country: string | null } {
  const parts: string[] = [];
  let country: string | null = null;
  for (const loc of asArray(posting.jobLocation as Json | Json[])) {
    const addr = loc?.address as Json | string | undefined;
    if (typeof addr === "string") parts.push(addr);
    else if (addr) {
      const c = addr.addressCountry;
      country ??= str(typeof c === "object" && c ? (c as Json).name : c);
      parts.push(
        [addr.addressLocality, addr.addressRegion, addr.postalCode]
          .map(str)
          .filter(Boolean)
          .join(", "),
      );
    }
  }
  return { text: parts.filter(Boolean).join("; ") || null, country };
}

function salary(posting: Json) {
  const base = posting.baseSalary as Json | undefined;
  if (!base || typeof base !== "object") return null;
  const value = base.value as Json | number | undefined;
  const v = typeof value === "object" && value ? value : { value };
  const unit = str((v as Json).unitText ?? base.unitText)?.toUpperCase();
  const period: SalaryPeriod | null =
    unit === "YEAR"
      ? "year"
      : unit === "MONTH"
        ? "month"
        : unit === "DAY"
          ? "day"
          : unit === "HOUR"
            ? "hour"
            : null;
  const num = (x: unknown) => (x == null ? null : Number(x));
  return {
    min: num((v as Json).minValue ?? (v as Json).value),
    max: num((v as Json).maxValue),
    currency: str(base.currency),
    period,
  };
}

export const jsonLdAdapter: SourceAdapter<Config> = {
  type: "jsonld",
  label: "Career page (JSON-LD)",
  description: "Crawls company career pages for schema.org JobPosting data. Respects robots.txt.",
  requiredEnv: [],
  configSchema,
  exampleConfig: {
    startUrls: ["https://example.com/careers"],
    companyName: "Example Ltd",
    followLinks: true,
    linkPattern: "job|career|vacanc|position|opening|role",
    maxPages: 50,
    ukOnly: true,
  },

  async *crawl(config, { http, log }) {
    const queue: { url: string; depth: number }[] = config.startUrls.map((url) => ({
      url,
      depth: 0,
    }));
    const seen = new Set(config.startUrls);
    const linkRe = new RegExp(config.linkPattern, "i");
    let pages = 0;

    while (queue.length && pages < config.maxPages) {
      const { url, depth } = queue.shift()!;
      let html: string;
      try {
        html = await http.getText(url, { checkRobots: true });
        pages++;
      } catch (err) {
        if (err instanceof RobotsDisallowedError) log(`skip (robots.txt): ${url}`);
        else log(`failed: ${url}: ${(err as Error).message}`);
        continue;
      }

      const postings = extractJobPostings(html);
      if (postings.length) {
        yield postings.map((posting) => {
          const id =
            str((posting.identifier as Json | undefined)?.value) ??
            str(posting.identifier) ??
            str(posting.url);
          return {
            sourceJobId: id ?? sha1([url, posting.title]),
            payload: { pageUrl: url, posting } satisfies Payload,
          };
        });
      }

      if (config.followLinks && depth === 0) {
        const $ = cheerio.load(html);
        const origin = new URL(url).origin;
        $("a[href]").each((_, a) => {
          try {
            const next = new URL($(a).attr("href")!, url);
            next.hash = "";
            const href = next.toString();
            if (next.origin === origin && linkRe.test(next.pathname) && !seen.has(href)) {
              seen.add(href);
              queue.push({ url: href, depth: 1 });
            }
          } catch {
            /* bad href */
          }
        });
      }
    }
    log(`jsonld: crawled ${pages} pages`);
  },

  toDraft(payload, config) {
    const { pageUrl, posting } = payload as Payload;
    const loc = locationText(posting);
    const remoteFlag: RemoteType | null =
      str(posting.jobLocationType)?.toUpperCase() === "TELECOMMUTE" ? "remote" : null;
    const countryIsUk = loc.country
      ? /^(gb|uk|united kingdom|great britain)$/i.test(loc.country)
      : false;
    if (config.ukOnly && !countryIsUk && !isUkLocation(loc.text) && remoteFlag !== "remote")
      return null;

    const org = posting.hiringOrganization as Json | string | undefined;
    const company =
      config.companyName ??
      (typeof org === "string" ? org : str(org?.name)) ??
      new URL(pageUrl).hostname;
    const id =
      str((posting.identifier as Json | undefined)?.value) ??
      str(posting.identifier) ??
      str(posting.url);

    return {
      sourceJobId: id ?? sha1([pageUrl, posting.title]),
      url: str(posting.url) ?? pageUrl,
      title: str(posting.title) ?? "Untitled role",
      company,
      locationRaw: loc.text,
      remote: remoteFlag,
      employmentRaw: asArray(posting.employmentType as string | string[]).join(" ") || null,
      salary: salary(posting),
      descriptionHtml: str(posting.description),
      category: str(posting.occupationalCategory) ?? str(posting.industry),
      postedAt: str(posting.datePosted) ? new Date(str(posting.datePosted)!) : null,
      expiresAt: str(posting.validThrough) ? new Date(str(posting.validThrough)!) : null,
    };
  },
};

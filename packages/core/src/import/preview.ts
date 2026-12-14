import { jsonLdAdapter, extractJobPostings } from "../adapters/jsonld";
import { greenhouseAdapter } from "../adapters/greenhouse";
import { leverAdapter } from "../adapters/lever";
import { env } from "../env";
import { normalizeHttpUrl, SAVED_JOB_LIMITS } from "../job-input";
import { decodeEntities, htmlToText } from "../normalize/text";
import type { JobDraft } from "../types";
import { classifyJobUrl } from "./classify";
import { formatSalaryText } from "./salary-text";
import { safeFetch, SafeFetchError, type SafeFetchOptions } from "./safe-fetch";

export interface JobPreview {
  title: string;
  company: string;
  location: string | null;
  url: string;
  salaryText: string | null;
  descriptionSnippet: string | null;
}

export type PreviewFailure =
  | "invalid_url"
  | "unsupported_site"
  | "blocked_url"
  | "not_found"
  | "timeout"
  | "too_large"
  | "unsupported_content"
  | "multiple_jobs"
  | "no_job_found"
  | "fetch_failed";

export type PreviewResult = { ok: true; job: JobPreview } | { ok: false; reason: PreviewFailure };

export type Fetcher = typeof safeFetch;

export interface PreviewDeps {
  fetcher?: Fetcher;
  userAgent?: string;
}

const SNIPPET_MAX = 400;

function clean(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const text = Array.from(value, (c) =>
    c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f ? " " : c,
  )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (text === "") return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function snippetOf(draft: JobDraft): string | null {
  const text =
    draft.descriptionText ??
    (draft.descriptionHtml ? htmlToText(decodeEntities(draft.descriptionHtml)) : null);
  return clean(text, SNIPPET_MAX);
}

export function draftToPreview(draft: JobDraft, url: string): JobPreview | null {
  const title = clean(draft.title, SAVED_JOB_LIMITS.title);
  const company = clean(draft.company, SAVED_JOB_LIMITS.company);
  if (!title || !company) return null;
  return {
    title,
    company,
    location: clean(draft.locationRaw, SAVED_JOB_LIMITS.location),
    url,
    salaryText: formatSalaryText(draft.salary),
    descriptionSnippet: snippetOf(draft),
  };
}

function failureOf(err: unknown): PreviewFailure {
  if (!(err instanceof SafeFetchError)) return "fetch_failed";
  switch (err.reason) {
    case "blocked":
      return "blocked_url";
    case "timeout":
      return "timeout";
    case "too_large":
      return "too_large";
    case "bad_content_type":
      return "unsupported_content";
    case "http_error":
      return err.status === 404 || err.status === 410 ? "not_found" : "fetch_failed";
    default:
      return "fetch_failed";
  }
}

function sameUrl(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    x.hash = "";
    y.hash = "";
    return x.href.replace(/\/$/, "") === y.href.replace(/\/$/, "");
  } catch {
    return false;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function fetchJson(
  fetcher: Fetcher,
  url: string,
  base: Omit<SafeFetchOptions, "accept">,
): Promise<unknown> {
  const res = await fetcher(url, { ...base, accept: "json" });
  try {
    return JSON.parse(res.body);
  } catch {
    throw new SafeFetchError("bad_content_type", "The site did not return JSON");
  }
}

export async function previewJobFromUrl(
  rawUrl: string,
  deps: PreviewDeps = {},
): Promise<PreviewResult> {
  const url = normalizeHttpUrl(rawUrl);
  if (!url) return { ok: false, reason: "invalid_url" };
  const kind = classifyJobUrl(url);
  if (kind.kind === "unsupported_site") return { ok: false, reason: "unsupported_site" };

  const fetcher = deps.fetcher ?? safeFetch;
  const base = { userAgent: deps.userAgent ?? env().CRAWLER_USER_AGENT };

  try {
    if (kind.kind === "greenhouse") {
      const payload = await fetchJson(
        fetcher,
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(kind.board)}/jobs/${encodeURIComponent(kind.jobId)}`,
        base,
      );
      if (!isRecord(payload) || typeof payload.title !== "string")
        return { ok: false, reason: "no_job_found" };
      const draft = greenhouseAdapter.toDraft(payload, { boardToken: kind.board });
      const job = draft && draftToPreview(draft, url);
      return job ? { ok: true, job } : { ok: false, reason: "no_job_found" };
    }

    if (kind.kind === "lever") {
      const host = kind.instance === "eu" ? "api.eu.lever.co" : "api.lever.co";
      const payload = await fetchJson(
        fetcher,
        `https://${host}/v0/postings/${encodeURIComponent(kind.site)}/${encodeURIComponent(kind.jobId)}`,
        base,
      );
      if (!isRecord(payload) || typeof payload.text !== "string")
        return { ok: false, reason: "no_job_found" };
      const draft = leverAdapter.toDraft(payload, { site: kind.site, instance: kind.instance });
      const job = draft && draftToPreview(draft, url);
      return job ? { ok: true, job } : { ok: false, reason: "no_job_found" };
    }

    const page = await fetcher(url, { ...base, accept: "html" });
    const postings = extractJobPostings(page.body).filter(
      (p) => typeof p.title === "string" && p.title.trim() !== "",
    );
    if (postings.length === 0) return { ok: false, reason: "no_job_found" };
    const matching = postings.filter((p) => typeof p.url === "string" && sameUrl(p.url, page.url));
    const chosen = postings.length === 1 ? postings[0] : matching.length === 1 ? matching[0] : null;
    if (!chosen) return { ok: false, reason: "multiple_jobs" };
    const config = jsonLdAdapter.configSchema.parse({ startUrls: [page.url] });
    const draft = jsonLdAdapter.toDraft({ pageUrl: page.url, posting: chosen }, config);
    const job = draft && draftToPreview(draft, normalizeHttpUrl(page.url) ?? url);
    return job ? { ok: true, job } : { ok: false, reason: "no_job_found" };
  } catch (err) {
    return { ok: false, reason: failureOf(err) };
  }
}

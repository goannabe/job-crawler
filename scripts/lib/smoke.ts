export const DEFAULT_SMOKE_BASE_URL = "http://localhost:3000";

export function resolveBaseUrl(vars: { SMOKE_BASE_URL?: string | undefined }): string {
  const raw = vars.SMOKE_BASE_URL?.trim() || DEFAULT_SMOKE_BASE_URL;
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error(`SMOKE_BASE_URL must be an http or https URL, got ${url.protocol}`);
  return url.origin;
}

export interface HttpCheck {
  name: string;
  path: string;
  status: number;
  contentType?: RegExp;
  json?: (body: unknown) => string | null;
  text?: (body: string, baseUrl: string) => string | null;
}

export function healthCheck(expectBuild?: string): HttpCheck {
  const expected = expectBuild?.trim();
  return {
    name: "health",
    path: "/api/health",
    status: 200,
    contentType: /json/,
    json: (b) => {
      const body = b as { status?: string; build?: string };
      if (body?.status !== "ok") return "status is not ok";
      if (expected && body.build !== expected)
        return `serving build ${body.build ?? "unknown"}, expected ${expected}`;
      return null;
    },
  };
}

export function robotsCheck(): HttpCheck {
  return {
    name: "robots.txt names this site",
    path: "/robots.txt",
    status: 200,
    contentType: /text\/plain/,
    text: (body, baseUrl) => {
      const line = /^sitemap:\s*(\S+)/im.exec(body)?.[1];
      if (!line) return "no Sitemap line";
      let host: string;
      try {
        host = new URL(line).host;
      } catch {
        return `Sitemap line is not a URL: ${line}`;
      }
      return host === new URL(baseUrl).host
        ? null
        : `Sitemap host ${host} does not match ${new URL(baseUrl).host}`;
    },
  };
}

export const HTTP_CHECKS: HttpCheck[] = [
  healthCheck(),
  { name: "home page", path: "/", status: 200, contentType: /html/ },
  {
    name: "software engineering page",
    path: "/software-engineering",
    status: 200,
    contentType: /html/,
  },
  {
    name: "public jobs list",
    path: "/api/v1/jobs?pageSize=1",
    status: 200,
    contentType: /json/,
    json: (b) => (Array.isArray((b as { data?: unknown })?.data) ? null : "no data array"),
  },
  {
    name: "openapi document",
    path: "/api/v1/openapi.json",
    status: 200,
    contentType: /json/,
    json: (b) => ((b as { openapi?: string })?.openapi ? null : "not an OpenAPI document"),
  },
  robotsCheck(),
  {
    name: "admin API is closed to anonymous callers",
    path: "/api/v1/crawl/settings",
    status: 401,
    contentType: /json/,
  },
];

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

type FetchLike = (
  url: string,
  init: { redirect: "manual"; signal: AbortSignal },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text?(): Promise<string>;
}>;

export async function runHttpChecks(
  baseUrl: string,
  fetchImpl: FetchLike = (u, i) => fetch(u, i) as ReturnType<FetchLike>,
  checks: HttpCheck[] = HTTP_CHECKS,
  timeoutMs = 20_000,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of checks) {
    try {
      const res = await fetchImpl(`${baseUrl}${check.path}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      let problem: string | null = null;
      if (res.status !== check.status) problem = `expected HTTP ${check.status}, got ${res.status}`;
      const type = res.headers.get("content-type") ?? "";
      if (!problem && check.contentType && !check.contentType.test(type))
        problem = `unexpected content type "${type}"`;
      if (!problem && check.json) problem = check.json(await res.json());
      if (!problem && check.text) {
        if (!res.text) throw new Error("response has no text body");
        problem = check.text(await res.text(), baseUrl);
      }
      results.push({ name: check.name, ok: problem === null, detail: problem ?? "ok" });
    } catch (err) {
      results.push({ name: check.name, ok: false, detail: (err as Error).message });
    }
  }
  return results;
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: FetchLike;
  checks?: HttpCheck[];
  timeoutMs?: number;
  onRetry?: (attempt: number, failing: CheckResult[], delayMs: number) => void;
}

export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  return Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
}

export async function runHttpChecksWithRetry(
  baseUrl: string,
  options: RetryOptions = {},
): Promise<CheckResult[]> {
  const {
    attempts = 1,
    baseDelayMs = 3000,
    maxDelayMs = 30_000,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    fetchImpl,
    timeoutMs,
    onRetry,
  } = options;
  let pending = options.checks ?? HTTP_CHECKS;
  const final = new Map<string, CheckResult>();
  for (let attempt = 1; attempt <= Math.max(1, attempts); attempt++) {
    const results = await runHttpChecks(baseUrl, fetchImpl, pending, timeoutMs);
    for (const r of results) final.set(r.name, r);
    const failing = results.filter((r) => !r.ok);
    pending = pending.filter((c) => failing.some((r) => r.name === c.name));
    if (pending.length === 0 || attempt >= attempts) break;
    const delay = backoffDelay(attempt, baseDelayMs, maxDelayMs);
    onRetry?.(attempt, failing, delay);
    await sleep(delay);
  }
  return (options.checks ?? HTTP_CHECKS).map((c) => final.get(c.name)!);
}

export function resolveAttempts(vars: { SMOKE_ATTEMPTS?: string | undefined }): number {
  const raw = vars.SMOKE_ATTEMPTS?.trim();
  if (!raw) return 1;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 30)
    throw new Error(`SMOKE_ATTEMPTS must be a whole number from 1 to 30, got "${raw}"`);
  return n;
}

export function buildChecks(vars: { SMOKE_EXPECT_BUILD?: string | undefined }): HttpCheck[] {
  return HTTP_CHECKS.map((c) => (c.name === "health" ? healthCheck(vars.SMOKE_EXPECT_BUILD) : c));
}

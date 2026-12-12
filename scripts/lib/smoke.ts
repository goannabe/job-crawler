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
}

export const HTTP_CHECKS: HttpCheck[] = [
  {
    name: "health",
    path: "/api/health",
    status: 200,
    contentType: /json/,
    json: (b) => ((b as { status?: string })?.status === "ok" ? null : "status is not ok"),
  },
  { name: "home page", path: "/", status: 200, contentType: /html/ },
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
      results.push({ name: check.name, ok: problem === null, detail: problem ?? "ok" });
    } catch (err) {
      results.push({ name: check.name, ok: false, detail: (err as Error).message });
    }
  }
  return results;
}

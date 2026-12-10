import { APP_CONFIG } from "@ujc/core/config";

const { pageSizeOptions, defaultPageSize } = APP_CONFIG.pagination;

export type Params = Record<string, string | string[] | undefined>;

export interface ListChanges {
  page?: number | null;
  pageSize?: number | null;
  job?: number | null;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parsePositiveInt(raw: string | undefined | null): number | null {
  if (!raw || !/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

export function resolvePageSize(raw: string | undefined | null): number {
  const n = parsePositiveInt(raw);
  return n !== null && (pageSizeOptions as readonly number[]).includes(n) ? n : defaultPageSize;
}

export function resolvePage(raw: string | undefined | null): number {
  return parsePositiveInt(raw) ?? 1;
}

export function resolveJob(raw: string | undefined | null): number | null {
  return parsePositiveInt(raw);
}

export function toSearchParams(params: Params | URLSearchParams): URLSearchParams {
  if (params instanceof URLSearchParams) return new URLSearchParams(params);
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const v = first(value);
    if (v) out.set(key, v);
  }
  return out;
}

export function buildListQuery(current: Params | URLSearchParams, changes: ListChanges): string {
  const qs = toSearchParams(current);
  if ("pageSize" in changes) {
    if (changes.pageSize && changes.pageSize !== defaultPageSize)
      qs.set("pageSize", String(changes.pageSize));
    else qs.delete("pageSize");
  }
  if ("page" in changes) {
    if (changes.page && changes.page > 1) qs.set("page", String(changes.page));
    else qs.delete("page");
  }
  if ("job" in changes) {
    if (changes.job) qs.set("job", String(changes.job));
    else qs.delete("job");
  }
  const text = qs.toString();
  return text ? `?${text}` : "";
}

export function buildListHref(
  pathname: string,
  current: Params | URLSearchParams,
  changes: ListChanges,
): string {
  return `${pathname}${buildListQuery(current, changes)}`;
}

export function pageHref(pathname: string, current: Params | URLSearchParams, page: number) {
  return buildListHref(pathname, current, { page, job: null });
}

export function pageSizeChangeHref(
  pathname: string,
  current: Params | URLSearchParams,
  pageSize: number,
) {
  return buildListHref(pathname, current, { pageSize, page: 1, job: null });
}

import {
  EMPLOYMENT_TYPES,
  REMOTE_TYPES,
  ROLE_CATEGORIES,
  SOURCE_TYPES,
  type EmploymentType,
  type RemoteType,
  type RoleCategory,
  type SourceType,
} from "@ujc/core/types";
import type { JobSearchParams } from "@ujc/core/services";
import { resolvePage, resolvePageSize, type Params } from "@/lib/job-list-url";

export const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

const pick = <T extends string>(v: string | undefined, allowed: readonly T[]) =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

const int = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

export function parseJobSearchParams(sp: Params, fixedCategory?: RoleCategory): JobSearchParams {
  return {
    q: one(sp.q),
    location: one(sp.location),
    remote: pick<RemoteType>(one(sp.remote), REMOTE_TYPES),
    employmentType: pick<EmploymentType>(one(sp.type), EMPLOYMENT_TYPES),
    source: pick<SourceType>(one(sp.source), SOURCE_TYPES),
    category: fixedCategory ?? pick<RoleCategory>(one(sp.category), ROLE_CATEGORIES),
    salaryMin: int(one(sp.minSalary)),
    postedWithinDays: int(one(sp.posted)),
    sort: one(sp.sort) === "salary" ? "salary" : "newest",
    page: resolvePage(one(sp.page)),
    pageSize: resolvePageSize(one(sp.pageSize)),
  };
}

export const CATEGORY_FILTER_OPTIONS: readonly { value: "" | RoleCategory; label: string }[] = [
  { value: "", label: "All roles" },
  { value: "software_engineering", label: "Software engineering" },
  { value: "other", label: "Other roles" },
];

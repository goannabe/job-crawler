export const SOURCE_TYPES = ["reed", "greenhouse", "lever", "jsonld", "apify"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const REMOTE_TYPES = ["onsite", "hybrid", "remote", "unknown"] as const;
export type RemoteType = (typeof REMOTE_TYPES)[number];

export const EMPLOYMENT_TYPES = [
  "full_time",
  "part_time",
  "contract",
  "temporary",
  "internship",
  "unknown",
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const ROLE_CATEGORIES = ["software_engineering", "other"] as const;
export type RoleCategory = (typeof ROLE_CATEGORIES)[number];

export const SALARY_PERIODS = ["year", "month", "day", "hour"] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export interface RawRecord {
  sourceJobId: string;
  payload: unknown;
  hashInput?: unknown;
}

export interface JobDraft {
  sourceJobId: string;
  url: string;
  title: string;
  company: string;
  locationRaw?: string | null;
  locationHints?: string[];
  countryCode?: string | null;
  remote?: RemoteType | null;
  employmentRaw?: string | null;
  salary?: {
    min?: number | null;
    max?: number | null;
    currency?: string | null;
    period?: SalaryPeriod | null;
    raw?: string | null;
  } | null;
  descriptionHtml?: string | null;
  descriptionText?: string | null;
  category?: string | null;
  postedAt?: Date | null;
  expiresAt?: Date | null;
}

export interface NormalizedJob {
  sourceJobId: string;
  url: string;
  title: string;
  titleNormalized: string;
  company: string;
  companyNormalized: string;
  locationRaw: string | null;
  city: string | null;
  region: string | null;
  postcodeArea: string | null;
  remote: RemoteType;
  employmentType: EmploymentType;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  salaryAnnualMin: number | null;
  salaryAnnualMax: number | null;
  salaryRaw: string | null;
  description: string | null;
  category: string | null;
  roleCategory: RoleCategory;
  postedAt: Date | null;
  expiresAt: Date | null;
  dedupeKey: string;
  contentHash: string;
}

export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SAVED_JOB_STATUSES = ["saved", "applied", "interview", "offer", "rejected"] as const;
export type SavedJobStatus = (typeof SAVED_JOB_STATUSES)[number];

export const SAVED_JOB_ORIGINS = ["crawled", "manual", "imported"] as const;
export type SavedJobOrigin = (typeof SAVED_JOB_ORIGINS)[number];

export const USER_SAVED_JOB_ORIGINS = ["manual", "imported"] as const;
export type UserSavedJobOrigin = (typeof USER_SAVED_JOB_ORIGINS)[number];

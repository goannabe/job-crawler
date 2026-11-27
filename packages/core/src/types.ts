export const SOURCE_TYPES = ["adzuna", "reed", "greenhouse", "lever", "jsonld"] as const;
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

export const SALARY_PERIODS = ["year", "month", "day", "hour"] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

/** One record exactly as a source returned it (the "bronze" layer). */
export interface RawRecord {
  /** Stable ID of the posting inside its source. */
  sourceJobId: string;
  /** Untouched source payload; stored as JSONB so we can re-normalise later without re-crawling. */
  payload: unknown;
  /**
   * What to hash to detect changes. Defaults to `payload`.
   * Adapters override it to ignore volatile fields (e.g. per-request tracking tokens).
   */
  hashInput?: unknown;
}

/**
 * What an adapter extracts from a raw payload: source-specific fields mapped onto
 * common names, but not yet cleaned. The shared normaliser turns this into a `NormalizedJob`.
 */
export interface JobDraft {
  sourceJobId: string;
  url: string;
  title: string;
  company: string;
  locationRaw?: string | null;
  /** Extra location strings (e.g. Adzuna's area hierarchy, Lever's allLocations). */
  locationHints?: string[];
  /** Explicit remote flag when the source provides one. */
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

/** The canonical, source-independent job (the "silver" layer). */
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
  postedAt: Date | null;
  expiresAt: Date | null;
  dedupeKey: string;
  contentHash: string;
}

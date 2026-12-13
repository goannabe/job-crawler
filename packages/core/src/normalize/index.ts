import type { JobDraft, NormalizedJob, SalaryPeriod, SourceType } from "../types";
import { detectRemote, normalizeCompany, normalizeEmployment, normalizeTitle } from "./fields";
import { parseLocation } from "./location";
import { classifyNormalizedTitle } from "./role-category";
import { annualise, inferPeriod, isPlausible, parseSalaryText } from "./salary";
import { collapseWhitespace, decodeEntities, htmlToText, sha1 } from "./text";

export * from "./fields";
export * from "./location";
export * from "./postcodes";
export * from "./role-category";
export * from "./salary";
export * from "./text";
export * from "./uk-policy";

const MAX_DESCRIPTION = 20_000;

function cleanNumber(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function buildDedupeKey(
  job: Pick<NormalizedJob, "companyNormalized" | "titleNormalized" | "city" | "region" | "remote">,
): string {
  const place = job.remote === "remote" && !job.city ? "remote" : (job.city ?? job.region ?? "uk");
  return [job.companyNormalized, job.titleNormalized, place.toLowerCase()].join("|");
}

export function normalizeDraft(
  draft: JobDraft,
  opts: { sourceType?: SourceType } = {},
): NormalizedJob {
  const title = collapseWhitespace(htmlToText(decodeEntities(draft.title)));
  const company = collapseWhitespace(draft.company || "Unknown");

  const description = draft.descriptionText
    ? collapseWhitespace(draft.descriptionText)
    : draft.descriptionHtml
      ? htmlToText(draft.descriptionHtml)
      : null;

  const loc = parseLocation(draft.locationRaw, draft.locationHints);
  const remote = detectRemote(
    draft.remote,
    title,
    draft.locationRaw,
    ...(draft.locationHints ?? []),
  );

  let salaryMin = cleanNumber(draft.salary?.min);
  let salaryMax = cleanNumber(draft.salary?.max);
  let salaryPeriod: SalaryPeriod | null = draft.salary?.period ?? null;
  let salaryRaw = draft.salary?.raw ?? null;
  let salaryCurrency = draft.salary?.currency?.toUpperCase() ?? null;

  if (salaryMin == null && salaryMax == null) {
    const parsed =
      parseSalaryText(draft.salary?.raw) ??
      parseSalaryText(title) ??
      parseSalaryText(description?.slice(0, 5000));
    if (parsed) {
      salaryMin = parsed.min;
      salaryMax = parsed.max;
      salaryPeriod = parsed.period;
      salaryRaw = parsed.raw;
      salaryCurrency = "GBP";
    }
  } else {
    salaryPeriod ??= inferPeriod(salaryMin, salaryMax);
    salaryCurrency ??= "GBP";
    if (salaryMin != null && salaryMax != null && salaryMax < salaryMin)
      [salaryMin, salaryMax] = [salaryMax, salaryMin];
    const ref = salaryMax ?? salaryMin;
    if (salaryPeriod && ref != null && !isPlausible(ref, salaryPeriod)) {
      salaryMin = salaryMax = null;
      salaryPeriod = null;
    }
  }
  const gbp = salaryCurrency === "GBP";

  const titleNormalized = normalizeTitle(title);
  const companyNormalized = normalizeCompany(company);

  const partial = {
    sourceJobId: draft.sourceJobId,
    url: draft.url,
    title,
    titleNormalized,
    company,
    companyNormalized,
    locationRaw: draft.locationRaw?.trim() || null,
    city: loc.city,
    region: loc.region,
    postcodeArea: loc.postcodeArea,
    remote,
    employmentType: normalizeEmployment(draft.employmentRaw),
    salaryMin,
    salaryMax,
    salaryCurrency: salaryMin != null || salaryMax != null ? salaryCurrency : null,
    salaryPeriod: salaryMin != null || salaryMax != null ? salaryPeriod : null,
    salaryAnnualMin: gbp ? annualise(salaryMin, salaryPeriod) : null,
    salaryAnnualMax: gbp ? annualise(salaryMax, salaryPeriod) : null,
    salaryRaw,
    description: description ? description.slice(0, MAX_DESCRIPTION) : null,
    category: draft.category?.trim() || null,
    roleCategory: classifyNormalizedTitle(titleNormalized, { sourceType: opts.sourceType })
      .category,
    postedAt: validDate(draft.postedAt),
    expiresAt: validDate(draft.expiresAt),
  };

  return {
    ...partial,
    dedupeKey: buildDedupeKey(partial),
    contentHash: sha1([
      partial.title,
      partial.company,
      partial.locationRaw,
      partial.salaryMin,
      partial.salaryMax,
      partial.description,
    ]),
  };
}

function validDate(d: Date | null | undefined): Date | null {
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
}

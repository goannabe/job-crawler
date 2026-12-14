import { isDateOnly, normalizeHttpUrl, SAVED_JOB_LIMITS } from "@ujc/core/job-input";
import {
  SAVED_JOB_STATUSES,
  type SavedJobOrigin,
  type SavedJobStatus,
  type UserSavedJobOrigin,
} from "@ujc/core/types";

export interface JobFormValues {
  title: string;
  company: string;
  location: string;
  url: string;
  salaryText: string;
  status: SavedJobStatus;
  appliedAt: string;
  notes: string;
}

export type JobFormErrors = Partial<Record<keyof JobFormValues, string>>;

export interface PreviewJob {
  title: string;
  company: string;
  location: string | null;
  url: string;
  salaryText: string | null;
  descriptionSnippet: string | null;
}

export interface ManualPayload {
  title: string;
  company: string;
  location?: string;
  url?: string;
  salaryText?: string;
  notes?: string;
  status: SavedJobStatus;
  appliedAt?: string;
  origin: UserSavedJobOrigin;
}

const URL_MESSAGE = "Enter a web address starting with http:// or https://.";
const DATE_MESSAGE = "Enter a valid date.";

const tooLong = (max: number) => `Use ${max} characters or fewer.`;

export function emptyJobForm(url = ""): JobFormValues {
  return {
    title: "",
    company: "",
    location: "",
    url,
    salaryText: "",
    status: "saved",
    appliedAt: "",
    notes: "",
  };
}

export function formFromPreview(job: PreviewJob): JobFormValues {
  return {
    ...emptyJobForm(job.url),
    title: job.title,
    company: job.company,
    location: job.location ?? "",
    salaryText: job.salaryText ?? "",
  };
}

export function isJobFormDirty(initial: JobFormValues, current: JobFormValues): boolean {
  return FORM_FIELD_ORDER.some((k) => initial[k] !== current[k]);
}

export function validateImportUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; message: string } {
  if (raw.trim() === "") return { ok: false, message: "Paste the link to a job posting." };
  const url = normalizeHttpUrl(raw);
  if (!url) return { ok: false, message: URL_MESSAGE };
  return { ok: true, url };
}

const FAILURE_MESSAGES: Record<string, string> = {
  invalid_url: "That doesn't look like a web link, so enter the details below.",
  unsupported_site: "This site doesn't allow reading job pages, so enter the details below.",
  blocked_url: "We can't read that link, so enter the details below.",
  not_found: "We couldn't find a job at that link. It may have closed, so enter the details below.",
  timeout: "That site took too long to answer, so enter the details below.",
  too_large: "That page is too large to read, so enter the details below.",
  unsupported_content: "That link isn't a web page we can read, so enter the details below.",
  multiple_jobs:
    "That page lists several jobs. Paste the link to one job, or enter the details below.",
  no_job_found: "We couldn't find job details on that page, so enter them below.",
};

export function previewFailureMessage(reason: string): string {
  return FAILURE_MESSAGES[reason] ?? "We couldn't read that page, so enter the details below.";
}

export function originLabel(origin: SavedJobOrigin): string | null {
  if (origin === "manual") return "Added by you";
  if (origin === "imported") return "Imported";
  return null;
}

function checkLength(
  errors: JobFormErrors,
  key: "title" | "company" | "location" | "salaryText" | "notes",
  value: string,
) {
  if (value.length > SAVED_JOB_LIMITS[key]) errors[key] = tooLong(SAVED_JOB_LIMITS[key]);
}

export function validateJobForm(
  values: JobFormValues,
  origin: UserSavedJobOrigin,
): { ok: true; payload: ManualPayload } | { ok: false; errors: JobFormErrors } {
  const errors: JobFormErrors = {};
  const title = values.title.trim();
  const company = values.company.trim();
  const location = values.location.trim();
  const salaryText = values.salaryText.trim();
  const rawUrl = values.url.trim();
  const appliedAt = values.appliedAt.trim();

  if (title === "") errors.title = "Enter the job title.";
  else checkLength(errors, "title", title);
  if (company === "") errors.company = "Enter the company.";
  else checkLength(errors, "company", company);
  checkLength(errors, "location", location);
  checkLength(errors, "salaryText", salaryText);
  checkLength(errors, "notes", values.notes);

  const url = rawUrl === "" ? null : normalizeHttpUrl(rawUrl);
  if (rawUrl !== "" && !url) errors.url = URL_MESSAGE;
  if (appliedAt !== "" && !isDateOnly(appliedAt)) errors.appliedAt = DATE_MESSAGE;
  if (!SAVED_JOB_STATUSES.includes(values.status)) errors.status = "Choose a column.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    payload: {
      title,
      company,
      status: values.status,
      origin,
      ...(location ? { location } : {}),
      ...(url ? { url } : {}),
      ...(salaryText ? { salaryText } : {}),
      ...(values.notes.trim() ? { notes: values.notes } : {}),
      ...(appliedAt ? { appliedAt } : {}),
    },
  };
}

export const FORM_FIELD_ORDER: (keyof JobFormValues)[] = [
  "title",
  "company",
  "location",
  "url",
  "salaryText",
  "status",
  "appliedAt",
  "notes",
];

export function firstErrorField(errors: JobFormErrors): keyof JobFormValues | null {
  return FORM_FIELD_ORDER.find((k) => errors[k] !== undefined) ?? null;
}

export interface DetailsDraft {
  title: string;
  company: string;
  location: string;
  url: string;
  salaryText: string;
  appliedAt: string;
  notes: string;
}

export interface PanelJob {
  origin: SavedJobOrigin;
  title: string;
  company: string;
  location: string | null;
  url: string | null;
  salaryText: string | null;
  appliedAt: string | null;
  notes: string | null;
}

export type DetailsErrors = Partial<Record<keyof DetailsDraft, string>>;

export type DetailsPatch = Partial<{
  title: string;
  company: string;
  location: string | null;
  url: string | null;
  salaryText: string | null;
  appliedAt: string | null;
  notes: string;
}>;

export function isEditableOrigin(origin: SavedJobOrigin): boolean {
  return origin !== "crawled";
}

export function detailsFromJob(job: PanelJob): DetailsDraft {
  return {
    title: job.title,
    company: job.company,
    location: job.location ?? "",
    url: job.url ?? "",
    salaryText: job.salaryText ?? "",
    appliedAt: job.appliedAt ?? "",
    notes: job.notes ?? "",
  };
}

export function buildDetailsPatch(
  job: PanelJob,
  draft: DetailsDraft,
): { ok: true; patch: DetailsPatch } | { ok: false; errors: DetailsErrors } {
  const base = detailsFromJob(job);
  const errors: DetailsErrors = {};
  const patch: DetailsPatch = {};

  if (draft.notes !== base.notes) {
    if (draft.notes.length > SAVED_JOB_LIMITS.notes) errors.notes = tooLong(SAVED_JOB_LIMITS.notes);
    else patch.notes = draft.notes;
  }

  const appliedAt = draft.appliedAt.trim();
  if (appliedAt !== base.appliedAt) {
    if (appliedAt !== "" && !isDateOnly(appliedAt)) errors.appliedAt = DATE_MESSAGE;
    else patch.appliedAt = appliedAt === "" ? null : appliedAt;
  }

  if (isEditableOrigin(job.origin)) {
    for (const key of ["title", "company"] as const) {
      const value = draft[key].trim();
      if (value === base[key]) continue;
      if (value === "")
        errors[key] = key === "title" ? "Enter the job title." : "Enter the company.";
      else if (value.length > SAVED_JOB_LIMITS[key]) errors[key] = tooLong(SAVED_JOB_LIMITS[key]);
      else patch[key] = value;
    }
    for (const key of ["location", "salaryText"] as const) {
      const value = draft[key].trim();
      if (value === base[key]) continue;
      if (value.length > SAVED_JOB_LIMITS[key]) errors[key] = tooLong(SAVED_JOB_LIMITS[key]);
      else patch[key] = value === "" ? null : value;
    }
    const rawUrl = draft.url.trim();
    if (rawUrl !== base.url) {
      const url = rawUrl === "" ? null : normalizeHttpUrl(rawUrl);
      if (rawUrl !== "" && !url) errors.url = URL_MESSAGE;
      else if (url !== (job.url ?? null)) patch.url = url;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, patch };
}

export function hasChanges(result: ReturnType<typeof buildDetailsPatch>): boolean {
  return !result.ok || Object.keys(result.patch).length > 0;
}

export function safeLinkHref(url: string | null): string | null {
  return url ? normalizeHttpUrl(url) : null;
}

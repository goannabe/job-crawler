import { APP_CONFIG } from "./config";

export const SAVED_JOB_LIMITS = {
  title: 200,
  company: 200,
  location: 200,
  url: 2000,
  salaryText: 200,
  notes: 2000,
} as const;

export const MAX_SAVED_JOBS_PER_USER = 1000;

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > SAVED_JOB_LIMITS.url) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.hostname === "") return null;
  const href = url.href;
  return href.length > SAVED_JOB_LIMITS.url ? null : href;
}

export function isDateOnly(raw: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return false;
  const year = Number(m[1]);
  if (year < MIN_YEAR || year > MAX_YEAR) return false;
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === raw;
}

export function dateOnlyToDate(raw: string): Date {
  return new Date(`${raw}T00:00:00.000Z`);
}

export function dateToDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const londonDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_CONFIG.crawl.scheduleTimezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayDateOnly(now: Date = new Date()): string {
  const part = (type: string) => londonDay.formatToParts(now).find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

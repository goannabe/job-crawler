import type { EmploymentType, RemoteType, SalaryPeriod, SourceType } from "@ujc/core";

const PERIOD_LABEL: Record<SalaryPeriod, string> = {
  year: "/yr",
  month: "/mo",
  day: "/day",
  hour: "/hr",
};

function money(n: number, currency: string) {
  const symbol =
    currency === "GBP" ? "£" : currency === "EUR" ? "€" : currency === "USD" ? "$" : `${currency} `;
  if (n >= 10_000) return `${symbol}${Math.round(n / 1000)}k`;
  return `${symbol}${n.toLocaleString("en-GB")}`;
}

export function formatSalary(
  min: number | null,
  max: number | null,
  period: SalaryPeriod | null,
  currency: string | null,
) {
  if (min == null && max == null) return null;
  const c = currency ?? "GBP";
  const range =
    min != null && max != null && min !== max
      ? `${money(min, c)}–${money(max, c)}`
      : money((min ?? max)!, c);
  return `${range}${period ? PERIOD_LABEL[period] : ""}`;
}

export function timeAgo(date: Date | string | null): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function duration(start: Date | null, end: Date | null): string {
  if (!start) return "—";
  const ms = (end ?? new Date()).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export const REMOTE_LABEL: Record<RemoteType, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "",
};

export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  temporary: "Temporary",
  internship: "Internship",
  unknown: "",
};

export const SOURCE_LABEL: Record<SourceType, string> = {
  reed: "Reed",
  greenhouse: "Greenhouse",
  lever: "Lever",
  jsonld: "Career page",
  apify: "Apify",
};

export function formatMoney(minorUnits: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(minorUnits / 100);
  } catch {
    return `${(minorUnits / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function formatDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

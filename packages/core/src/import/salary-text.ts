import { SAVED_JOB_LIMITS } from "../job-input";

interface SalaryParts {
  min?: number | null;
  max?: number | null;
  currency?: string | null;
  period?: "year" | "month" | "day" | "hour" | null;
}

const SYMBOLS: Record<string, string> = { GBP: "£", USD: "$", EUR: "€" };
const PERIODS: Record<string, string> = {
  year: "a year",
  month: "a month",
  day: "a day",
  hour: "an hour",
};

function amount(n: number, prefix: string): string {
  const hasPence = !Number.isInteger(n);
  return `${prefix}${n.toLocaleString("en-GB", {
    minimumFractionDigits: hasPence ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSalaryText(salary: SalaryParts | null | undefined): string | null {
  if (!salary) return null;
  const min = typeof salary.min === "number" && Number.isFinite(salary.min) ? salary.min : null;
  const max = typeof salary.max === "number" && Number.isFinite(salary.max) ? salary.max : null;
  const lo = min ?? max;
  if (lo === null || lo <= 0) return null;
  const code = salary.currency?.trim().toUpperCase() ?? "";
  const prefix = SYMBOLS[code] ?? (/^[A-Z]{3}$/.test(code) ? `${code} ` : "");
  const range =
    min !== null && max !== null && max > min
      ? `${amount(min, prefix)} - ${amount(max, prefix)}`
      : amount(lo, prefix);
  const period = salary.period ? PERIODS[salary.period] : null;
  return `${range}${period ? ` ${period}` : ""}`.slice(0, SAVED_JOB_LIMITS.salaryText);
}

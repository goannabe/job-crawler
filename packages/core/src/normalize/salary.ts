import type { SalaryPeriod } from "../types";

export interface ParsedSalary {
  min: number | null;
  max: number | null;
  period: SalaryPeriod | null;
  raw: string | null;
}

/** Rough UK conversion factors used only for sorting/filtering by annual pay. */
const ANNUAL_FACTOR: Record<SalaryPeriod, number> = {
  year: 1,
  month: 12,
  day: 225, // ~45 working weeks for contractors
  hour: 1950, // 37.5h x 52 weeks
};

/** Plausible ranges per period; anything outside is probably not a salary ("£2bn raised"). */
const PLAUSIBLE: Record<SalaryPeriod, [number, number]> = {
  year: [10_000, 600_000],
  month: [800, 50_000],
  day: [80, 3_000],
  hour: [8, 400],
};

/** Guess the period from magnitude when the source doesn't say (Reed mixes annual and daily rates). */
export function inferPeriod(min: number | null, max: number | null): SalaryPeriod | null {
  const ref = max ?? min;
  if (ref == null || ref <= 0) return null;
  if (ref < 150) return "hour";
  if (ref < 3_000) return "day";
  if (ref < 10_000) return "month";
  return "year";
}

export function isPlausible(value: number, period: SalaryPeriod): boolean {
  const [lo, hi] = PLAUSIBLE[period];
  return value >= lo && value <= hi;
}

export function annualise(value: number | null, period: SalaryPeriod | null): number | null {
  if (value == null || period == null) return null;
  return Math.round(value * ANNUAL_FACTOR[period]);
}

const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?`;
const SALARY_RE = new RegExp(
  String.raw`£\s*${AMOUNT}(?:\s*(?:-|–|—|to)\s*£?\s*${AMOUNT})?([^£\n]{0,40})`,
  "gi",
);

function toNumber(digits: string, k: string | undefined): number {
  const n = Number(digits.replace(/,/g, ""));
  return k ? n * 1000 : n;
}

function periodFromText(tail: string): SalaryPeriod | null {
  const t = tail.toLowerCase();
  if (/(per\s*annum|p\.?\s?a\.?\b|a\s+year|per\s+year|\/\s*y(ea)?r|annual|annum)/.test(t))
    return "year";
  if (/(per\s+day|\/\s*day|a\s+day|daily|p\/d\b|\bpd\b|day\s+rate)/.test(t)) return "day";
  if (/(per\s+hour|\/\s*h(ou)?r|an\s+hour|hourly|\bph\b|p\/h\b)/.test(t)) return "hour";
  if (/(per\s+month|\/\s*month|a\s+month|monthly|\bpcm\b)/.test(t)) return "month";
  return null;
}

/** Extracts the first plausible GBP salary from free text, e.g. "£45k - £55k per annum". */
export function parseSalaryText(text: string | null | undefined): ParsedSalary | null {
  if (!text) return null;
  for (const m of text.matchAll(SALARY_RE)) {
    const [whole, a, ak, b, bk, tail = ""] = m;
    if (!a) continue;
    let min = toNumber(a, ak ?? (bk && !ak && b ? bk : undefined));
    let max = b ? toNumber(b, bk) : null;
    if (max != null && max < min) [min, max] = [max, min];
    const explicit = periodFromText(tail);
    const period = explicit ?? inferPeriod(min, max);
    if (!period) continue;
    // Without an explicit period, a lone small amount ("£500 learning budget") is too ambiguous.
    if (!explicit && max == null && period !== "year") continue;
    if (!isPlausible(min, period) || (max != null && !isPlausible(max, period))) continue;
    return { min, max, period, raw: whole.trim().slice(0, 80) };
  }
  return null;
}

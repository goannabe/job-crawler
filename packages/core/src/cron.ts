import cronParser from "cron-parser";
import { APP_CONFIG } from "./config";

const { parseExpression } = cronParser;

const NAMES: Record<string, string[]> = {
  month: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
  dow: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"],
};

interface FieldSpec {
  label: string;
  min: number;
  max: number;
  names?: string[];
  nameOffset?: number;
}

const FIELDS: FieldSpec[] = [
  { label: "minute", min: 0, max: 59 },
  { label: "hour", min: 0, max: 23 },
  { label: "day of month", min: 1, max: 31 },
  { label: "month", min: 1, max: 12, names: NAMES.month, nameOffset: 1 },
  { label: "day of week", min: 0, max: 7, names: NAMES.dow, nameOffset: 0 },
];

function toNumber(token: string, spec: FieldSpec): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  const idx = spec.names?.indexOf(token.toLowerCase()) ?? -1;
  return idx >= 0 ? idx + (spec.nameOffset ?? 0) : null;
}

function checkItem(item: string, spec: FieldSpec): string | null {
  const [range, step, ...extra] = item.split("/");
  if (extra.length > 0 || range === undefined || range === "") return `invalid ${spec.label}`;
  if (step !== undefined && (!/^\d+$/.test(step) || Number(step) < 1))
    return `invalid step in ${spec.label}`;
  if (range === "*") return null;
  const [lo, hi, ...rest] = range.split("-");
  if (rest.length > 0 || lo === undefined) return `invalid ${spec.label}`;
  const a = toNumber(lo, spec);
  const b = hi === undefined ? a : toNumber(hi, spec);
  if (a === null || b === null) return `invalid ${spec.label}`;
  if (a < spec.min || a > spec.max || b < spec.min || b > spec.max)
    return `${spec.label} must be between ${spec.min} and ${spec.max}`;
  if (a > b) return `invalid range in ${spec.label}`;
  return null;
}

export function normalizeCron(expression: string): string {
  return expression.trim().replace(/\s+/g, " ");
}

export function validateCron(expression: string): string | null {
  const parts = normalizeCron(expression).split(" ");
  if (parts.length !== 5)
    return "cron must have exactly 5 fields: minute hour day-of-month month day-of-week";
  for (const [i, spec] of FIELDS.entries()) {
    const field = parts[i]!;
    for (const item of field.split(",")) {
      const err = checkItem(item, spec);
      if (err) return err;
    }
  }
  if (!/^\d+$/.test(parts[0]!))
    return "minute must be a single fixed value (e.g. 0): crawling more often than hourly is not allowed";
  try {
    parseExpression(parts.join(" "), { tz: APP_CONFIG.crawl.scheduleTimezone }).next();
  } catch (err) {
    return `schedule never fires: ${(err as Error).message}`;
  }
  return null;
}

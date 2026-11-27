import type { EmploymentType, RemoteType } from "../types";
import { simplify } from "./text";

// ---------- Company ----------

const COMPANY_SUFFIXES = new Set([
  "ltd",
  "limited",
  "plc",
  "llp",
  "llc",
  "inc",
  "incorporated",
  "co",
  "uk",
  "gb",
  "corp",
]);

/** "Monzo Bank Ltd." -> "monzo bank", "The Hut Group plc" -> "hut group" */
export function normalizeCompany(name: string): string {
  const tokens = simplify(name).split(" ").filter(Boolean);
  if (tokens[0] === "the" && tokens.length > 1) tokens.shift();
  while (tokens.length > 1 && COMPANY_SUFFIXES.has(tokens[tokens.length - 1]!)) tokens.pop();
  return tokens.join(" ");
}

// ---------- Title ----------

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bsnr\b|\bsr\b/g, "senior"],
  [/\bjnr\b|\bjr\b/g, "junior"],
  [/\bmgr\b/g, "manager"],
  [/\bengr?\b/g, "engineer"],
  [/\bdev\b/g, "developer"],
  [/\bswe\b/g, "software engineer"],
  [/\bsde\b/g, "software engineer"],
  [/\bml\b/g, "machine learning"],
  [/\bassoc\b/g, "associate"],
  [/\bexec\b/g, "executive"],
  [/\bi{3}\b/g, "3"],
  [/\bii\b/g, "2"],
];

/** Words that, alone in a " - " separated segment, describe location/terms rather than the role. */
const NOISE_WORDS = new Set([
  "remote",
  "hybrid",
  "onsite",
  "on",
  "site",
  "office",
  "uk",
  "united",
  "kingdom",
  "england",
  "scotland",
  "wales",
  "london",
  "manchester",
  "birmingham",
  "leeds",
  "bristol",
  "edinburgh",
  "glasgow",
  "cardiff",
  "belfast",
  "permanent",
  "perm",
  "contract",
  "temporary",
  "temp",
  "full",
  "part",
  "time",
  "fulltime",
  "parttime",
  "flexible",
  "working",
  "based",
  "or",
  "and",
  "m",
  "f",
  "d",
  "w",
  "x",
  "home",
  "from",
  "wfh",
  "days",
  "week",
  "up",
  "to",
  "per",
  "annum",
  "k",
  "day",
  "rate",
  "outside",
  "inside",
  "ir35",
  "immediate",
  "start",
  "urgent",
  "north",
  "south",
  "east",
  "west",
  "central",
  "midlands",
  "yorkshire",
  "northern",
  "ireland",
  "nationwide",
  "month",
  "months",
  "ftc",
  "fixed",
  "term",
  "maternity",
  "cover",
]);

/** True when a title fragment only describes place/terms (or is empty), not the role itself. */
function isNoise(fragment: string): boolean {
  const words = simplify(fragment).split(" ").filter(Boolean);
  return words.every((w) => NOISE_WORDS.has(w) || /^\d+$/.test(w));
}

/**
 * Normalises a job title for matching:
 * "Sr. Back-End Engineer (Python) - London / Hybrid" -> "senior backend engineer"
 */
export function normalizeTitle(title: string): string {
  let t = title.toLowerCase();
  t = t.replace(/£\s*[\d,.]+\s*k?(\s*(-|–|to)\s*£?\s*[\d,.]+\s*k?)?/g, " "); // salaries
  // Bracketed qualifiers: drop noise like "(Hybrid)" or "(m/f/d)", but keep meaningful ones —
  // "Product Designer (Motion)" and "(Retail)" are different roles and must not merge.
  t = t.replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (_, a: string | undefined, b: string | undefined) => {
    const inner = a ?? b ?? "";
    return isNoise(inner) ? " " : ` ${inner} `;
  });
  t = t.replace(/\bback[\s-]?end\b/g, "backend");
  t = t.replace(/\bfront[\s-]?end\b/g, "frontend");
  t = t.replace(/\bfull[\s-]?stack\b/g, "fullstack");
  t = t.replace(/\bdev[\s-]?ops\b/g, "devops");
  t = t.replace(/\bdev[\s-]?sec[\s-]?ops\b/g, "devsecops");

  // Split on separators commonly used to append location/terms, keep meaningful segments.
  const segments = t.split(/\s+[-–—|:]\s+|\s*[|/,]\s*/);
  const kept = segments.filter((seg) => !isNoise(seg));
  let out = simplify((kept.length ? kept : segments).join(" "));
  for (const [re, rep] of ABBREVIATIONS) out = out.replace(re, rep);
  return out.replace(/\s+/g, " ").trim();
}

// ---------- Remote ----------

export function detectRemote(
  explicit: RemoteType | null | undefined,
  ...texts: (string | null | undefined)[]
): RemoteType {
  if (explicit && explicit !== "unknown") return explicit;
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (!t) return "unknown";
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\b(fully remote|remote[- ]first|100% remote|work from home|wfh|remote)\b/.test(t))
    return "remote";
  if (/\b(on[- ]?site|in[- ]office|office[- ]based)\b/.test(t)) return "onsite";
  return "unknown";
}

// ---------- Employment type ----------

export function normalizeEmployment(raw: string | null | undefined): EmploymentType {
  if (!raw) return "unknown";
  const t = raw.toLowerCase();
  if (/intern|placement|apprentice/.test(t)) return "internship";
  if (/contract|freelance|interim|ftc|fixed[\s_-]?term/.test(t)) return "contract";
  if (/temp/.test(t)) return "temporary";
  if (/part/.test(t)) return "part_time";
  if (/full|perm/.test(t)) return "full_time";
  return "unknown";
}

import { createHash } from "node:crypto";
import * as cheerio from "cheerio";

export function sha1(input: unknown): string {
  const s = typeof input === "string" ? input : stableStringify(input);
  return createHash("sha1").update(s).digest("hex");
}

/** JSON.stringify with sorted keys, so hashes don't change when key order does. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

export function collapseWhitespace(s: string): string {
  return s
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Decodes HTML entities (Greenhouse double-encodes its HTML). */
export function decodeEntities(s: string): string {
  return cheerio.load(`<textarea>${s}</textarea>`)("textarea").text();
}

/** Converts HTML to readable plain text, keeping paragraph and list breaks. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*(p|div|h[1-6]|li|ul|ol|tr|section|article)\s*>/gi, "\n");
  return collapseWhitespace(cheerio.load(withBreaks).root().text());
}

/** Lowercase, strip accents, turn punctuation into spaces. */
export function simplify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

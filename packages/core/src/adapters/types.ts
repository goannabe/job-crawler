import type { z } from "zod";
import type { Env } from "../env";
import type { PoliteHttp } from "../http";
import type { JobDraft, RawRecord, SourceType } from "../types";

export interface CrawlContext {
  http: PoliteHttp;
  env: Env;
  log: (msg: string) => void;
}

/**
 * Every job source implements this interface. Adding a new site = writing one adapter.
 *   crawl()   : talk to the source, yield batches of raw records (bronze)
 *   toDraft() : map ONE raw payload onto common field names (pre-normalisation)
 * Keeping these separate means we can re-run toDraft() over stored raw data
 * after fixing a bug, without re-crawling.
 */
export interface SourceAdapter<C = Record<string, unknown>> {
  type: SourceType;
  label: string;
  description: string;
  /** Env vars that must be set for this adapter to work. */
  requiredEnv: (keyof Env)[];
  configSchema: z.ZodType<C>;
  exampleConfig: C;
  crawl(config: C, ctx: CrawlContext): AsyncIterable<RawRecord[]>;
  /** Return null to skip a record (e.g. not in the UK). */
  toDraft(payload: unknown, config: C): JobDraft | null;
}

/** Splits an array into chunks; adapters yield in batches so the pipeline can stream. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

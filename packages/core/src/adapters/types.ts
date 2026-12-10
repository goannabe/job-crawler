import type { z } from "zod";
import type { Env } from "../env";
import type { PoliteHttp } from "../http";
import type { JobDraft, RawRecord, SourceType } from "../types";

export interface CrawlContext {
  http: PoliteHttp;
  env: Env;
  log: (msg: string) => void;
}

export interface SourceAdapter<C = Record<string, unknown>> {
  type: SourceType;
  label: string;
  description: string;
  requiredEnv: (keyof Env)[];
  configSchema: z.ZodType<C>;
  exampleConfig: C;
  crawl(config: C, ctx: CrawlContext): AsyncIterable<RawRecord[]>;
  toDraft(payload: unknown, config: C): JobDraft | null;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

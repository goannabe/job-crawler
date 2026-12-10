import { getDb } from "../db";
import type { SourceType } from "../types";
import { normalizePaging, type Page } from "./pagination";

export const RUN_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface RunSummary {
  id: number;
  sourceName: string;
  sourceType: SourceType;
  status: RunStatus;
  trigger: string;
  fetched: number;
  newOrChanged: number;
  processed: number;
  skipped: number;
  limitReached: boolean;
  note: string | null;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface RunListParams {
  status?: RunStatus;
  page?: number;
  pageSize?: number;
}

export async function listRuns(p: RunListParams = {}): Promise<Page<RunSummary>> {
  const { page, pageSize } = normalizePaging(p.page, p.pageSize);
  const where = p.status ? { status: p.status } : {};
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.crawlRun.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { source: { select: { name: true, type: true } } },
    }),
    db.crawlRun.count({ where }),
  ]);
  return {
    data: rows.map((r) => ({
      id: r.id,
      sourceName: r.source.name,
      sourceType: r.source.type,
      status: r.status,
      trigger: r.trigger,
      fetched: r.fetched,
      newOrChanged: r.newOrChanged,
      processed: r.processed,
      skipped: r.skipped,
      limitReached: r.limitReached,
      note: r.note,
      error: r.error,
      createdAt: r.createdAt,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
    })),
    page,
    pageSize,
    total,
  };
}

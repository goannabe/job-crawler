import { getDb } from "../db";
import type { SourceType } from "../types";

export interface SourceSummary {
  id: number;
  key: string;
  name: string;
  type: SourceType;
  publicVisible: boolean;
  lastCrawledAt: Date | null;
  jobCount: number;
  lastRunStatus: string | null;
  lastRunError: string | null;
}

export async function listSources(): Promise<SourceSummary[]> {
  const rows = await getDb().source.findMany({
    orderBy: [{ type: "asc" }, { name: "asc" }],
    include: {
      _count: { select: { jobs: true } },
      crawlRuns: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, error: true },
      },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    key: s.key,
    name: s.name,
    type: s.type,
    publicVisible: s.publicVisible,
    lastCrawledAt: s.lastCrawledAt,
    jobCount: s._count.jobs,
    lastRunStatus: s.crawlRuns[0]?.status ?? null,
    lastRunError: s.crawlRuns[0]?.error ?? null,
  }));
}

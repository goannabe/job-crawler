import type { SourceType } from "@ujc/core/types";
import { SOURCE_LABEL } from "@/lib/format";

export interface SourceCount {
  type: SourceType;
  name: string;
  count: number;
}

export interface SourceSummaryView {
  badges: { type: SourceType; count: number }[];
  more: number;
  label: string;
}

export const MAX_SOURCE_BADGES = 3;

export function summariseSources(
  sources: SourceCount[],
  listingCount: number,
  maxBadges = MAX_SOURCE_BADGES,
): SourceSummaryView {
  const byType = new Map<SourceType, number>();
  for (const s of sources) byType.set(s.type, (byType.get(s.type) ?? 0) + s.count);
  const all = [...byType.entries()].map(([type, count]) => ({ type, count }));
  const badges = all.slice(0, maxBadges);
  const more = Math.max(0, all.length - badges.length);

  let label: string;
  if (listingCount === 1) label = "1 listing";
  else if (all.length === 1) label = `${listingCount} listings on ${SOURCE_LABEL[all[0]!.type]}`;
  else label = `${listingCount} listings`;

  return { badges, more, label };
}

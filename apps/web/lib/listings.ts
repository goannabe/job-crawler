export interface ListingRow {
  id: number;
  url: string;
  sourceName: string;
  sourceType: string;
  locationRaw: string | null;
  city: string | null;
  region: string | null;
  postedAt: Date | string | null;
  hidden?: boolean;
}

export interface ListingGroup {
  sourceName: string;
  sourceType: string;
  hidden: boolean;
  rows: ListingRow[];
}

export function locationLabel(l: Pick<ListingRow, "locationRaw" | "city" | "region">): string {
  const raw = l.locationRaw?.trim();
  if (raw) return raw;
  const place = [l.city, l.region && l.region !== l.city ? l.region : null]
    .filter(Boolean)
    .join(", ");
  return place || "Location not given";
}

export function groupListings(listings: ListingRow[]): ListingGroup[] {
  const groups = new Map<string, ListingGroup>();
  for (const l of listings) {
    const group = groups.get(l.sourceName) ?? {
      sourceName: l.sourceName,
      sourceType: l.sourceType,
      hidden: l.hidden === true,
      rows: [],
    };
    group.rows.push(l);
    groups.set(l.sourceName, group);
  }
  return [...groups.values()].sort((a, b) => a.sourceName.localeCompare(b.sourceName));
}

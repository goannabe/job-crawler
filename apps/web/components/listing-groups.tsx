import type { SourceType } from "@ujc/core/types";
import { Badge, SourceBadge } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { groupListings, locationLabel, type ListingRow } from "@/lib/listings";

export type { ListingRow };

export function ListingGroups({ listings }: { listings: ListingRow[] }) {
  const groups = groupListings(listings);
  const locations = new Set(listings.map((l) => locationLabel(l).toLowerCase()));
  const hasLocations = listings.some((l) => locationLabel(l) !== "Location not given");

  return (
    <section>
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
        Listings ({listings.length})
      </h3>
      {hasLocations && locations.size > 1 && (
        <p className="mt-1 text-xs text-muted">Posted in {locations.size} locations</p>
      )}
      <div className="mt-3 space-y-5">
        {groups.map((g) => (
          <div key={g.sourceName}>
            <div className="flex items-center gap-2">
              <SourceBadge type={g.sourceType as SourceType} />
              <span className="text-sm font-medium text-fg">{g.sourceName}</span>
              {g.hidden && (
                <Badge
                  tone="amber"
                  title="Only admins see this: the source is hidden from the public site"
                >
                  Hidden from public
                </Badge>
              )}
              <span className="text-xs text-muted">
                {g.rows.length} listing{g.rows.length === 1 ? "" : "s"}
              </span>
            </div>
            <ul className="mt-2 divide-y divide-line-soft rounded-lg border border-line-soft">
              {g.rows.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-fg">{locationLabel(l)}</p>
                    <p className="text-xs text-muted">Posted {timeAgo(l.postedAt)}</p>
                  </div>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary shrink-0 px-3 py-1.5 text-xs focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    Apply on {l.sourceName} ↗
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

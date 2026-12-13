import Link from "next/link";
import { pageHref, type Params } from "@/lib/job-list-url";
import { pageWindow } from "@/lib/pagination";

const base =
  "inline-flex min-w-9 items-center justify-center rounded-lg border px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600";
const idle = `${base} border-line-strong bg-surface text-body hover:bg-surface-muted`;
const disabled = `${base} cursor-not-allowed border-line bg-surface-muted text-muted`;
const active = `${base} border-brand-600 bg-brand-600 text-white`;

export function Pagination({
  current,
  total,
  params,
  pathname = "/",
}: {
  current: number;
  total: number;
  params: Params;
  pathname?: string;
}) {
  if (total <= 1) return null;
  const items = pageWindow(current, total);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-center gap-1.5">
      {current > 1 ? (
        <Link href={pageHref(pathname, params, current - 1)} rel="prev" className={idle}>
          <span aria-hidden="true">←</span>
          <span className="ml-1">Previous</span>
        </Link>
      ) : (
        <span aria-disabled="true" className={disabled}>
          <span aria-hidden="true">←</span>
          <span className="ml-1">Previous</span>
        </span>
      )}

      {items.map((item, i) =>
        item === "ellipsis" ? (
          <span key={`e${i}`} aria-hidden="true" className="px-1 text-muted">
            …
          </span>
        ) : item === current ? (
          <span key={item} aria-current="page" className={active}>
            {item}
          </span>
        ) : (
          <Link
            key={item}
            href={pageHref(pathname, params, item)}
            aria-label={`Page ${item}`}
            className={idle}
          >
            {item}
          </Link>
        ),
      )}

      {current < total ? (
        <Link href={pageHref(pathname, params, current + 1)} rel="next" className={idle}>
          <span className="mr-1">Next</span>
          <span aria-hidden="true">→</span>
        </Link>
      ) : (
        <span aria-disabled="true" className={disabled}>
          <span className="mr-1">Next</span>
          <span aria-hidden="true">→</span>
        </span>
      )}
    </nav>
  );
}

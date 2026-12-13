import type { ReactNode } from "react";
import type { SourceType } from "@ujc/core";
import { SOURCE_LABEL } from "@/lib/format";

type Tone = "gray" | "green" | "amber" | "red" | "blue" | "violet";

const TONES: Record<Tone, string> = {
  gray: "bg-surface-sunken text-body ring-line",
  green:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/30",
  amber:
    "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/30",
  red: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-400/10 dark:text-red-300 dark:ring-red-400/30",
  blue: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/30",
  violet:
    "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-400/10 dark:text-violet-300 dark:ring-violet-400/30",
};

export function Badge({
  tone = "gray",
  children,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

const SOURCE_TONE: Record<SourceType, Tone> = {
  reed: "red",
  greenhouse: "green",
  lever: "violet",
  jsonld: "amber",
  apify: "blue",
};

export function SourceBadge({ type, children }: { type: SourceType; children?: ReactNode }) {
  return <Badge tone={SOURCE_TONE[type]}>{children ?? SOURCE_LABEL[type]}</Badge>;
}

export function StatusBadge({ status, title }: { status: string | null; title?: string }) {
  if (!status) return <span className="text-muted">—</span>;
  const tone: Tone =
    status === "succeeded"
      ? "green"
      : status === "failed"
        ? "red"
        : status === "running"
          ? "blue"
          : "amber";
  return (
    <Badge tone={tone} title={title}>
      {status === "running" && (
        <span className="mr-1 size-1.5 animate-pulse rounded-full bg-current" />
      )}
      {status}
    </Badge>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1 text-sm text-soft">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card px-6 py-14 text-center">
      <p className="text-base font-medium text-fg">{title}</p>
      {children && <div className="mt-2 text-sm text-soft">{children}</div>}
    </div>
  );
}

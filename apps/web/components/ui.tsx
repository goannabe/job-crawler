import type { ReactNode } from "react";
import type { SourceType } from "@ujc/core";
import { SOURCE_LABEL } from "@/lib/format";

type Tone = "gray" | "green" | "amber" | "red" | "blue" | "violet";

const TONES: Record<Tone, string> = {
  gray: "bg-gray-100 text-gray-700 ring-gray-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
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
  adzuna: "blue",
  reed: "red",
  greenhouse: "green",
  lever: "violet",
  jsonld: "amber",
};

export function SourceBadge({ type, children }: { type: SourceType; children?: ReactNode }) {
  return <Badge tone={SOURCE_TONE[type]}>{children ?? SOURCE_LABEL[type]}</Badge>;
}

export function StatusBadge({ status, title }: { status: string | null; title?: string }) {
  if (!status) return <span className="text-gray-400">—</span>;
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
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-gray-600">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card px-6 py-14 text-center">
      <p className="text-base font-medium text-gray-900">{title}</p>
      {children && <div className="mt-2 text-sm text-gray-600">{children}</div>}
    </div>
  );
}

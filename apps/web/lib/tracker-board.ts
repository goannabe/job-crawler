import { SAVED_JOB_STATUSES, type SavedJobOrigin, type SavedJobStatus } from "@ujc/core/types";

export interface BoardJob {
  id: number;
  clusterId: number | null;
  title: string;
  company: string;
  location: string | null;
  status: SavedJobStatus;
  notes: string | null;
  url: string | null;
  salaryText: string | null;
  appliedAt: string | null;
  origin: SavedJobOrigin;
  createdAt: string;
  updatedAt: string;
}

export type BoardColumns = Record<SavedJobStatus, BoardJob[]>;

export interface SyncEntry {
  confirmed: SavedJobStatus;
  confirmedUpdatedAt: string;
  sent: SavedJobStatus;
  desired: SavedJobStatus;
}

export type SyncMap = Record<number, SyncEntry>;

export type MoveResult = { ok: true; server: BoardJob } | { ok: false };

export const STATUS_LABEL: Record<SavedJobStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

export function isSavedJobStatus(value: unknown): value is SavedJobStatus {
  return typeof value === "string" && (SAVED_JOB_STATUSES as readonly string[]).includes(value);
}

export function compareByUpdated(a: BoardJob, b: BoardJob): number {
  const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  return diff !== 0 ? diff : b.id - a.id;
}

export function groupByStatus(jobs: BoardJob[]): BoardColumns {
  const columns = Object.fromEntries(
    SAVED_JOB_STATUSES.map((s) => [s, [] as BoardJob[]]),
  ) as BoardColumns;
  for (const job of jobs) columns[job.status].push(job);
  for (const status of SAVED_JOB_STATUSES) columns[status].sort(compareByUpdated);
  return columns;
}

const laterOf = (a: string, b: string) => (Date.parse(a) >= Date.parse(b) ? a : b);

export function requestMove(
  sync: SyncMap,
  jobs: BoardJob[],
  id: number,
  to: SavedJobStatus,
  now: Date,
): { sync: SyncMap; jobs: BoardJob[]; send: SavedJobStatus | null } {
  const job = jobs.find((j) => j.id === id);
  if (!job) return { sync, jobs, send: null };
  const entry = sync[id];
  if ((entry ? entry.desired : job.status) === to) return { sync, jobs, send: null };
  const nextJobs = jobs.map((j) =>
    j.id === id ? { ...j, status: to, updatedAt: now.toISOString() } : j,
  );
  if (entry) {
    return { sync: { ...sync, [id]: { ...entry, desired: to } }, jobs: nextJobs, send: null };
  }
  return {
    sync: {
      ...sync,
      [id]: {
        confirmed: job.status,
        confirmedUpdatedAt: job.updatedAt,
        sent: to,
        desired: to,
      },
    },
    jobs: nextJobs,
    send: to,
  };
}

export function completeMove(
  sync: SyncMap,
  jobs: BoardJob[],
  id: number,
  result: MoveResult,
): {
  sync: SyncMap;
  jobs: BoardJob[];
  send: SavedJobStatus | null;
  failedTo: SavedJobStatus | null;
} {
  const entry = sync[id];
  if (!entry) return { sync, jobs, send: null, failedTo: null };
  const { [id]: _done, ...rest } = sync;
  const job = jobs.find((j) => j.id === id);
  if (!job) return { sync: rest, jobs, send: null, failedTo: null };

  if (result.ok) {
    const settled = entry.desired === entry.sent;
    const nextJobs = settled
      ? jobs.map((j) =>
          j.id === id
            ? {
                ...j,
                appliedAt: result.server.appliedAt,
                updatedAt: laterOf(j.updatedAt, result.server.updatedAt),
              }
            : j,
        )
      : jobs;
    if (settled) return { sync: rest, jobs: nextJobs, send: null, failedTo: null };
    return {
      sync: {
        ...sync,
        [id]: {
          ...entry,
          confirmed: entry.sent,
          confirmedUpdatedAt: laterOf(entry.confirmedUpdatedAt, result.server.updatedAt),
          sent: entry.desired,
        },
      },
      jobs,
      send: entry.desired,
      failedTo: null,
    };
  }

  if (entry.desired === entry.confirmed) {
    return {
      sync: rest,
      jobs: jobs.map((j) => (j.id === id ? { ...j, updatedAt: entry.confirmedUpdatedAt } : j)),
      send: null,
      failedTo: null,
    };
  }
  if (entry.desired !== entry.sent) {
    return {
      sync: { ...sync, [id]: { ...entry, sent: entry.desired } },
      jobs,
      send: entry.desired,
      failedTo: null,
    };
  }
  return {
    sync: rest,
    jobs: jobs.map((j) =>
      j.id === id ? { ...j, status: entry.confirmed, updatedAt: entry.confirmedUpdatedAt } : j,
    ),
    send: null,
    failedTo: entry.sent,
  };
}

export function applyServerJob(
  sync: SyncMap,
  jobs: BoardJob[],
  server: BoardJob,
): { sync: SyncMap; jobs: BoardJob[] } {
  const entry = sync[server.id];
  return {
    sync: entry
      ? {
          ...sync,
          [server.id]: {
            ...entry,
            confirmedUpdatedAt: laterOf(entry.confirmedUpdatedAt, server.updatedAt),
          },
        }
      : sync,
    jobs: jobs.map((j) =>
      j.id === server.id
        ? {
            ...j,
            title: server.title,
            company: server.company,
            location: server.location,
            url: server.url,
            salaryText: server.salaryText,
            appliedAt:
              entry || Date.parse(server.updatedAt) < Date.parse(j.updatedAt)
                ? j.appliedAt
                : server.appliedAt,
            notes: server.notes,
            updatedAt: laterOf(j.updatedAt, server.updatedAt),
          }
        : j,
    ),
  };
}

export function addJob(jobs: BoardJob[], created: BoardJob): BoardJob[] {
  return [created, ...jobs.filter((j) => j.id !== created.id)];
}

export interface XRange<T> {
  id: T;
  left: number;
  right: number;
}

export function columnAtX<T>(centreX: number, columns: XRange<T>[]): T | null {
  let best: XRange<T> | null = null;
  let bestGap = Infinity;
  for (const c of columns) {
    const gap = centreX < c.left ? c.left - centreX : centreX > c.right ? centreX - c.right : 0;
    if (gap < bestGap) {
      best = c;
      bestGap = gap;
    }
  }
  return best ? best.id : null;
}

export function neighbourInColumn(jobs: BoardJob[], id: number): number | null {
  const job = jobs.find((j) => j.id === id);
  if (!job) return null;
  const column = groupByStatus(jobs)[job.status];
  const i = column.findIndex((j) => j.id === id);
  return (column[i + 1] ?? column[i - 1])?.id ?? null;
}

export function removeJob(jobs: BoardJob[], id: number): BoardJob[] {
  return jobs.filter((j) => j.id !== id);
}

export function updatedAgo(updatedAt: string, now: Date): string {
  const ms = now.getTime() - Date.parse(updatedAt);
  if (!Number.isFinite(ms) || ms < 0) return "updated just now";
  if (ms < 3_600_000) return "updated less than an hour ago";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return `updated ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `updated ${days} ${days === 1 ? "day" : "days"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `updated ${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(days / 365);
  return `updated ${years} ${years === 1 ? "year" : "years"} ago`;
}

export function resolveView(raw: string | string[] | undefined): "board" | "list" {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "list" ? "list" : "board";
}

export function legacySavedRedirect(sp: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (key === "view" || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) qs.append(key, v);
  }
  qs.set("view", "list");
  return `/tracker?${qs.toString()}`;
}

export function trackerReturnTo(sp: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams();
  for (const key of ["status", "page", "view"]) {
    const raw = sp[key];
    const v = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (v) qs.set(key, v);
  }
  const query = qs.toString();
  return query ? `/tracker?${query}` : "/tracker";
}

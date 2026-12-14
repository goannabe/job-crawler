import { z } from "zod";
import { getDb, type Prisma, type SavedJob } from "../db";
import { BadRequestError, ConflictError, NotFoundError } from "../errors";
import {
  dateOnlyToDate,
  dateToDateOnly,
  isDateOnly,
  MAX_SAVED_JOBS_PER_USER,
  normalizeHttpUrl,
  SAVED_JOB_LIMITS,
  todayDateOnly,
} from "../job-input";
import {
  SAVED_JOB_STATUSES,
  USER_SAVED_JOB_ORIGINS,
  type SavedJobOrigin,
  type SavedJobStatus,
} from "../types";
import { normalizePaging, type Page } from "./pagination";
import { PUBLIC_SCOPE, seesHidden, type ViewerScope } from "./visibility";

export const NOTES_MAX = SAVED_JOB_LIMITS.notes;

export const savedJobStatusSchema = z.enum(SAVED_JOB_STATUSES);

export const notesSchema = z
  .string()
  .max(NOTES_MAX)
  .transform((v) => (v.trim() === "" ? null : v))
  .nullable();

export const savedJobCreateSchema = z.strictObject({
  clusterId: z.number().int().min(1).max(2_147_483_647),
  status: savedJobStatusSchema.optional(),
  notes: notesSchema.optional(),
});

const requiredText = (max: number) => z.string().trim().min(1).max(max);

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => (v.trim() === "" ? null : v.trim()))
    .nullable();

const urlField = z
  .string()
  .max(SAVED_JOB_LIMITS.url)
  .transform((v, ctx) => {
    if (v.trim() === "") return null;
    const url = normalizeHttpUrl(v);
    if (!url) {
      ctx.issues.push({
        code: "custom",
        message: "Enter a web address starting with http:// or https://",
        input: v,
      });
      return z.NEVER;
    }
    return url;
  })
  .nullable();

const dateField = z
  .string()
  .refine(isDateOnly, { message: "Use the format YYYY-MM-DD" })
  .nullable();

export const savedJobManualSchema = z.strictObject({
  title: requiredText(SAVED_JOB_LIMITS.title),
  company: requiredText(SAVED_JOB_LIMITS.company),
  location: optionalText(SAVED_JOB_LIMITS.location).optional(),
  url: urlField.optional(),
  salaryText: optionalText(SAVED_JOB_LIMITS.salaryText).optional(),
  notes: notesSchema.optional(),
  status: savedJobStatusSchema.optional(),
  appliedAt: dateField.optional(),
  origin: z.enum(USER_SAVED_JOB_ORIGINS).optional(),
});

export const savedJobPatchSchema = z
  .strictObject({
    status: savedJobStatusSchema.optional(),
    notes: notesSchema.optional(),
    title: requiredText(SAVED_JOB_LIMITS.title).optional(),
    company: requiredText(SAVED_JOB_LIMITS.company).optional(),
    location: optionalText(SAVED_JOB_LIMITS.location).optional(),
    url: urlField.optional(),
    salaryText: optionalText(SAVED_JOB_LIMITS.salaryText).optional(),
    appliedAt: dateField.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Provide at least one field to change",
  });

export type SavedJobCreate = z.infer<typeof savedJobCreateSchema>;
export type SavedJobPatch = z.infer<typeof savedJobPatchSchema>;
export type SavedJobManualCreate = z.infer<typeof savedJobManualSchema>;

export interface SavedJobView {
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
  createdAt: Date;
  updatedAt: Date;
}

export function toSavedJobView(row: SavedJob): SavedJobView {
  return {
    id: row.id,
    clusterId: row.clusterId,
    title: row.titleSnapshot,
    company: row.companySnapshot,
    location: row.locationSnapshot,
    status: row.status,
    notes: row.notes,
    url: row.url,
    salaryText: row.salaryText,
    appliedAt: row.appliedAt ? dateToDateOnly(row.appliedAt) : null,
    origin: row.origin,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function visibleSavedWhere(scope: ViewerScope): Prisma.SavedJobWhereInput {
  if (seesHidden(scope)) return {};
  return {
    OR: [{ clusterId: null }, { cluster: { jobs: { some: { source: { publicVisible: true } } } } }],
  };
}

type Snapshot = Pick<SavedJobView, "title" | "company" | "location">;

async function visibleSnapshots(clusterIds: number[]): Promise<Map<number, Snapshot>> {
  const jobs = await getDb().job.findMany({
    where: { clusterId: { in: clusterIds }, source: { publicVisible: true } },
    select: {
      clusterId: true,
      title: true,
      company: true,
      locationRaw: true,
      city: true,
      description: true,
    },
  });
  const best = new Map<number, (typeof jobs)[number]>();
  for (const j of jobs) {
    const current = best.get(j.clusterId!);
    if (!current || (j.description?.length ?? 0) > (current.description?.length ?? 0))
      best.set(j.clusterId!, j);
  }
  return new Map(
    [...best].map(([id, j]) => [
      id,
      { title: j.title, company: j.company, location: j.locationRaw ?? j.city },
    ]),
  );
}

async function withVisibleSnapshots(
  views: SavedJobView[],
  scope: ViewerScope,
): Promise<SavedJobView[]> {
  if (seesHidden(scope)) return views;
  const clusterIds = views.flatMap((v) => (v.clusterId === null ? [] : [v.clusterId]));
  if (clusterIds.length === 0) return views;
  const snapshots = await visibleSnapshots(clusterIds);
  return views.map((v) => ({
    ...v,
    ...(v.clusterId === null ? {} : snapshots.get(v.clusterId)),
  }));
}

export async function listSavedJobs(
  userId: string,
  p: { status?: SavedJobStatus; page?: number; pageSize?: number } = {},
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<Page<SavedJobView>> {
  const { page, pageSize } = normalizePaging(p.page, p.pageSize);
  const where: Prisma.SavedJobWhereInput = {
    userId,
    ...(p.status ? { status: p.status } : {}),
    ...visibleSavedWhere(scope),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.savedJob.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.savedJob.count({ where }),
  ]);
  return {
    data: await withVisibleSnapshots(rows.map(toSavedJobView), scope),
    page,
    pageSize,
    total,
  };
}

export const BOARD_SAVED_JOBS_CAP = 500;

export async function listBoardSavedJobs(
  userId: string,
  scope: ViewerScope = PUBLIC_SCOPE,
  cap: number = BOARD_SAVED_JOBS_CAP,
): Promise<{ data: SavedJobView[]; total: number; capped: boolean }> {
  const where: Prisma.SavedJobWhereInput = { userId, ...visibleSavedWhere(scope) };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.savedJob.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: cap,
    }),
    db.savedJob.count({ where }),
  ]);
  return {
    data: await withVisibleSnapshots(rows.map(toSavedJobView), scope),
    total,
    capped: total > rows.length,
  };
}

export async function listSavedIndex(
  userId: string,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<{ id: number; clusterId: number }[]> {
  const rows = await getDb().savedJob.findMany({
    where: { userId, clusterId: { not: null }, ...visibleSavedWhere(scope) },
    select: { id: true, clusterId: true },
    orderBy: { id: "desc" },
    take: 5000,
  });
  return rows.map((r) => ({ id: r.id, clusterId: r.clusterId! }));
}

async function createWithinCap(
  userId: string,
  data: Omit<Prisma.SavedJobUncheckedCreateInput, "userId">,
): Promise<SavedJob> {
  return getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const count = await tx.savedJob.count({ where: { userId } });
    if (count >= MAX_SAVED_JOBS_PER_USER)
      throw new ConflictError(
        `You can keep up to ${MAX_SAVED_JOBS_PER_USER} jobs in your tracker. Remove some to add more.`,
        "saved_jobs_limit",
      );
    return tx.savedJob.create({ data: { ...data, userId } });
  });
}

export async function saveJob(
  userId: string,
  input: SavedJobCreate,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<{ job: SavedJobView; created: boolean }> {
  const db = getDb();
  const cluster = await db.jobCluster.findUnique({
    where: { id: input.clusterId },
    include: {
      jobs: {
        where: seesHidden(scope) ? {} : { source: { publicVisible: true } },
        select: { title: true, company: true, locationRaw: true, city: true, description: true },
      },
    },
  });
  const visible = cluster !== null && cluster.jobs.length > 0;

  const existing = await db.savedJob.findUnique({
    where: { userId_clusterId: { userId, clusterId: input.clusterId } },
  });
  if (existing && (visible || seesHidden(scope))) {
    const [job] = await withVisibleSnapshots([toSavedJobView(existing)], scope);
    return { job: job!, created: false };
  }
  if (!cluster || !visible) throw new NotFoundError("Job not found", "job_not_found");
  const primary = [...cluster.jobs].sort(
    (a, b) => (b.description?.length ?? 0) - (a.description?.length ?? 0),
  )[0]!;

  try {
    const status = input.status ?? "saved";
    const row = await createWithinCap(userId, {
      clusterId: cluster.id,
      titleSnapshot: primary.title,
      companySnapshot: primary.company,
      locationSnapshot: primary.locationRaw ?? primary.city,
      status,
      notes: input.notes ?? null,
      appliedAt: status === "applied" ? dateOnlyToDate(todayDateOnly()) : null,
    });
    return { job: toSavedJobView(row), created: true };
  } catch (err) {
    const raced = await db.savedJob.findUnique({
      where: { userId_clusterId: { userId, clusterId: input.clusterId } },
    });
    if (raced) {
      const [job] = await withVisibleSnapshots([toSavedJobView(raced)], scope);
      return { job: job!, created: false };
    }
    throw err;
  }
}

export async function createManualSavedJob(
  userId: string,
  input: SavedJobManualCreate,
): Promise<SavedJobView> {
  const status = input.status ?? "saved";
  const appliedAt = input.appliedAt ?? (status === "applied" ? todayDateOnly() : null);
  const row = await createWithinCap(userId, {
    clusterId: null,
    titleSnapshot: input.title,
    companySnapshot: input.company,
    locationSnapshot: input.location ?? null,
    url: input.url ?? null,
    salaryText: input.salaryText ?? null,
    notes: input.notes ?? null,
    status,
    appliedAt: appliedAt ? dateOnlyToDate(appliedAt) : null,
    origin: input.origin ?? "manual",
  });
  return toSavedJobView(row);
}

const SNAPSHOT_FIELDS = ["title", "company", "location", "url", "salaryText"] as const;

export async function updateSavedJob(
  userId: string,
  id: number,
  patch: SavedJobPatch,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<SavedJobView> {
  const db = getDb();
  const scoped = { id, userId, ...visibleSavedWhere(scope) };
  const current = await db.savedJob.findFirst({ where: scoped });
  if (!current) throw new NotFoundError("Saved job not found", "saved_job_not_found");

  if (current.origin === "crawled") {
    const locked = SNAPSHOT_FIELDS.filter((f) => patch[f] !== undefined);
    if (locked.length > 0)
      throw new BadRequestError(
        `A job saved from a listing keeps its original details (${locked.join(", ")}). Only status, notes and date applied can change.`,
        "read_only_fields",
      );
  }

  const appliedAt =
    patch.appliedAt === undefined && patch.status === "applied" && current.appliedAt === null
      ? todayDateOnly()
      : patch.appliedAt;

  const result = await db.savedJob.updateMany({
    where: scoped,
    data: {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.title !== undefined ? { titleSnapshot: patch.title } : {}),
      ...(patch.company !== undefined ? { companySnapshot: patch.company } : {}),
      ...(patch.location !== undefined ? { locationSnapshot: patch.location } : {}),
      ...(patch.url !== undefined ? { url: patch.url } : {}),
      ...(patch.salaryText !== undefined ? { salaryText: patch.salaryText } : {}),
      ...(appliedAt !== undefined
        ? { appliedAt: appliedAt === null ? null : dateOnlyToDate(appliedAt) }
        : {}),
      updatedAt: new Date(),
    },
  });
  if (result.count === 0) throw new NotFoundError("Saved job not found", "saved_job_not_found");
  const row = await db.savedJob.findFirstOrThrow({ where: scoped });
  const [view] = await withVisibleSnapshots([toSavedJobView(row)], scope);
  return view!;
}

export async function deleteSavedJob(userId: string, id: number): Promise<void> {
  const result = await getDb().savedJob.deleteMany({ where: { id, userId } });
  if (result.count === 0) throw new NotFoundError("Saved job not found", "saved_job_not_found");
}

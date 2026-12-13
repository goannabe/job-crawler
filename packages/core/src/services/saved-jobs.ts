import { z } from "zod";
import { getDb, type Prisma, type SavedJob } from "../db";
import { NotFoundError } from "../errors";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "../types";
import { normalizePaging, type Page } from "./pagination";
import { PUBLIC_SCOPE, seesHidden, type ViewerScope } from "./visibility";

export const NOTES_MAX = 2000;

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

export const savedJobPatchSchema = z
  .strictObject({
    status: savedJobStatusSchema.optional(),
    notes: notesSchema.optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, {
    message: "Provide status or notes to change",
  });

export type SavedJobCreate = z.infer<typeof savedJobCreateSchema>;
export type SavedJobPatch = z.infer<typeof savedJobPatchSchema>;

export interface SavedJobView {
  id: number;
  clusterId: number | null;
  title: string;
  company: string;
  location: string | null;
  status: SavedJobStatus;
  notes: string | null;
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
    const row = await db.savedJob.create({
      data: {
        userId,
        clusterId: cluster.id,
        titleSnapshot: primary.title,
        companySnapshot: primary.company,
        locationSnapshot: primary.locationRaw ?? primary.city,
        status: input.status ?? "saved",
        notes: input.notes ?? null,
      },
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

export async function updateSavedJob(
  userId: string,
  id: number,
  patch: SavedJobPatch,
  scope: ViewerScope = PUBLIC_SCOPE,
): Promise<SavedJobView> {
  const db = getDb();
  const scoped = { id, userId, ...visibleSavedWhere(scope) };
  const result = await db.savedJob.updateMany({
    where: scoped,
    data: {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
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

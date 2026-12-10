import { z } from "zod";
import { getDb, type SavedJob } from "../db";
import { NotFoundError } from "../errors";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "../types";
import { normalizePaging, type Page } from "./pagination";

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

export async function listSavedJobs(
  userId: string,
  p: { status?: SavedJobStatus; page?: number; pageSize?: number } = {},
): Promise<Page<SavedJobView>> {
  const { page, pageSize } = normalizePaging(p.page, p.pageSize);
  const where = { userId, ...(p.status ? { status: p.status } : {}) };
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
  return { data: rows.map(toSavedJobView), page, pageSize, total };
}

export async function listSavedIndex(userId: string): Promise<{ id: number; clusterId: number }[]> {
  const rows = await getDb().savedJob.findMany({
    where: { userId, clusterId: { not: null } },
    select: { id: true, clusterId: true },
    orderBy: { id: "desc" },
    take: 5000,
  });
  return rows.map((r) => ({ id: r.id, clusterId: r.clusterId! }));
}

export async function saveJob(
  userId: string,
  input: SavedJobCreate,
): Promise<{ job: SavedJobView; created: boolean }> {
  const db = getDb();
  const existing = await db.savedJob.findUnique({
    where: { userId_clusterId: { userId, clusterId: input.clusterId } },
  });
  if (existing) return { job: toSavedJobView(existing), created: false };

  const cluster = await db.jobCluster.findUnique({
    where: { id: input.clusterId },
    include: {
      jobs: {
        select: { title: true, company: true, locationRaw: true, city: true, description: true },
      },
    },
  });
  if (!cluster || cluster.jobs.length === 0)
    throw new NotFoundError("Job not found", "job_not_found");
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
    if (raced) return { job: toSavedJobView(raced), created: false };
    throw err;
  }
}

export async function updateSavedJob(
  userId: string,
  id: number,
  patch: SavedJobPatch,
): Promise<SavedJobView> {
  const db = getDb();
  const result = await db.savedJob.updateMany({
    where: { id, userId },
    data: {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      updatedAt: new Date(),
    },
  });
  if (result.count === 0) throw new NotFoundError("Saved job not found", "saved_job_not_found");
  const row = await db.savedJob.findFirstOrThrow({ where: { id, userId } });
  return toSavedJobView(row);
}

export async function deleteSavedJob(userId: string, id: number): Promise<void> {
  const result = await getDb().savedJob.deleteMany({ where: { id, userId } });
  if (result.count === 0) throw new NotFoundError("Saved job not found", "saved_job_not_found");
}

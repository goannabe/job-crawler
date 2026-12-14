import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { NotFoundError } from "../errors";
import {
  deleteSavedJob,
  listBoardSavedJobs,
  listSavedIndex,
  listSavedJobs,
  saveJob,
  updateSavedJob,
} from "../services/saved-jobs";
import { createCluster, createUser, db, disconnect, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(disconnect);

async function twoUsers() {
  return { a: await createUser("a@example.com"), b: await createUser("b@example.com") };
}

describe("saved jobs CRUD", () => {
  it("creates a row with a title, company and location snapshot", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Backend Engineer", "Acme", "London, UK");
    const { job, created } = await saveJob(a.id, { clusterId: cluster.id });
    expect(created).toBe(true);
    expect(job).toMatchObject({
      clusterId: cluster.id,
      title: "Backend Engineer",
      company: "Acme",
      location: "London, UK",
      status: "saved",
      notes: null,
    });
  });

  it("accepts an initial status and notes", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, {
      clusterId: cluster.id,
      status: "applied",
      notes: "sent CV",
    });
    expect(job).toMatchObject({ status: "applied", notes: "sent CV" });
  });

  it("returns the existing row, not a duplicate, when saved twice", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    const first = await saveJob(a.id, { clusterId: cluster.id });
    const second = await saveJob(a.id, { clusterId: cluster.id, status: "offer" });
    expect(second.created).toBe(false);
    expect(second.job.id).toBe(first.job.id);
    expect(second.job.status).toBe("saved");
    expect(await db().savedJob.count()).toBe(1);
  });

  it("survives parallel saves of the same job", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    const results = await Promise.all(
      Array.from({ length: 5 }, () => saveJob(a.id, { clusterId: cluster.id })),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db().savedJob.count()).toBe(1);
  });

  it("lets two users save the same job independently", async () => {
    const { a, b } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    expect((await saveJob(a.id, { clusterId: cluster.id })).created).toBe(true);
    expect((await saveJob(b.id, { clusterId: cluster.id })).created).toBe(true);
  });

  it("is 404 for an unknown cluster", async () => {
    const { a } = await twoUsers();
    await expect(saveJob(a.id, { clusterId: 424242 })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("updates status and notes, and clears notes with null", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: cluster.id });
    const updated = await updateSavedJob(a.id, job.id, { status: "interview", notes: "Friday" });
    expect(updated).toMatchObject({ status: "interview", notes: "Friday" });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(job.updatedAt.getTime());
    const cleared = await updateSavedJob(a.id, job.id, { notes: null });
    expect(cleared).toMatchObject({ status: "interview", notes: null });
  });

  it("deletes a row", async () => {
    const { a } = await twoUsers();
    const cluster = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: cluster.id });
    await deleteSavedJob(a.id, job.id);
    expect(await db().savedJob.count()).toBe(0);
    await expect(deleteSavedJob(a.id, job.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("lists newest first with paging and a status filter", async () => {
    const { a } = await twoUsers();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const c = await createCluster(`Job ${i}`, "Acme");
      const { job } = await saveJob(a.id, { clusterId: c.id, status: i % 2 ? "applied" : "saved" });
      ids.push(job.id);
    }
    const all = await listSavedJobs(a.id, { pageSize: 2, page: 1 });
    expect(all.total).toBe(5);
    expect(all.data.map((j) => j.id)).toEqual([ids[4], ids[3]]);
    const page3 = await listSavedJobs(a.id, { pageSize: 2, page: 3 });
    expect(page3.data.map((j) => j.id)).toEqual([ids[0]]);
    const applied = await listSavedJobs(a.id, { status: "applied" });
    expect(applied.total).toBe(2);
    expect(applied.data.every((j) => j.status === "applied")).toBe(true);
  });

  it("lists the board newest-updated first, only for the caller, and flags a cap", async () => {
    const { a, b } = await twoUsers();
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const c = await createCluster(`Board ${i}`, "Acme");
      ids.push((await saveJob(a.id, { clusterId: c.id })).job.id);
    }
    const other = await createCluster("Not mine", "Beta");
    await saveJob(b.id, { clusterId: other.id });
    await updateSavedJob(a.id, ids[0]!, { status: "applied" });

    const board = await listBoardSavedJobs(a.id);
    expect(board.data.map((j) => j.id)).toEqual([ids[0], ids[2], ids[1]]);
    expect(board.total).toBe(3);
    expect(board.capped).toBe(false);

    const capped = await listBoardSavedJobs(a.id, undefined, 2);
    expect(capped.data).toHaveLength(2);
    expect(capped.total).toBe(3);
    expect(capped.capped).toBe(true);
  });

  it("does not flag the cap when the total equals it", async () => {
    const { a } = await twoUsers();
    for (let i = 0; i < 3; i++) {
      const c = await createCluster(`Edge ${i}`, "Acme");
      await saveJob(a.id, { clusterId: c.id });
    }
    const exact = await listBoardSavedJobs(a.id, undefined, 3);
    expect(exact.data).toHaveLength(3);
    expect(exact.total).toBe(3);
    expect(exact.capped).toBe(false);
    expect((await listBoardSavedJobs(a.id, undefined, 4)).capped).toBe(false);
    expect((await listBoardSavedJobs(a.id, undefined, 2)).capped).toBe(true);
  });

  it("keeps the snapshot of a board job whose cluster is gone", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Gone", "Acme");
    await saveJob(a.id, { clusterId: c.id });
    await db().jobCluster.delete({ where: { id: c.id } });
    const board = await listBoardSavedJobs(a.id);
    expect(board.data).toHaveLength(1);
    expect(board.data[0]).toMatchObject({ clusterId: null, title: "Gone" });
  });

  it("builds a cluster-to-saved-id index", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    expect(await listSavedIndex(a.id)).toEqual([{ id: job.id, clusterId: c.id }]);
  });
});

describe("isolation between users", () => {
  it("never shows another user's rows in a list", async () => {
    const { a, b } = await twoUsers();
    const c1 = await createCluster("A's job", "Acme");
    const c2 = await createCluster("B's job", "Beta");
    await saveJob(a.id, { clusterId: c1.id });
    await saveJob(b.id, { clusterId: c2.id });
    const listA = await listSavedJobs(a.id);
    const listB = await listSavedJobs(b.id);
    expect(listA.data.map((j) => j.title)).toEqual(["A's job"]);
    expect(listB.data.map((j) => j.title)).toEqual(["B's job"]);
    expect(listA.total).toBe(1);
    expect(await listSavedIndex(b.id)).toHaveLength(1);
  });

  it("is 404 when user B updates user A's row, and the row is untouched", async () => {
    const { a, b } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id, notes: "private" });
    await expect(
      updateSavedJob(b.id, job.id, { status: "rejected", notes: "hacked" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    const row = await db().savedJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(row).toMatchObject({ status: "saved", notes: "private" });
  });

  it("is 404 when user B deletes user A's row, and the row survives", async () => {
    const { a, b } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    await expect(deleteSavedJob(b.id, job.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await db().savedJob.count()).toBe(1);
  });

  it("gives a missing id and another user's id the same error", async () => {
    const { a, b } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    const other = await updateSavedJob(b.id, job.id, { status: "offer" }).catch((e) => e);
    const missing = await updateSavedJob(b.id, 999999, { status: "offer" }).catch((e) => e);
    expect(other.code).toBe(missing.code);
    expect(other.message).toBe(missing.message);
  });

  it("does not let B's save of the same job return A's row", async () => {
    const { a, b } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const first = await saveJob(a.id, { clusterId: c.id, notes: "A's note" });
    const second = await saveJob(b.id, { clusterId: c.id });
    expect(second.job.id).not.toBe(first.job.id);
    expect(second.job.notes).toBeNull();
  });
});

describe("cluster and user lifecycle", () => {
  it("keeps the snapshot and nulls the cluster when the cluster is deleted", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Backend Engineer", "Acme", "Leeds");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    await db().job.deleteMany({ where: { clusterId: c.id } });
    await db().jobCluster.delete({ where: { id: c.id } });
    const list = await listSavedJobs(a.id);
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({
      id: job.id,
      clusterId: null,
      title: "Backend Engineer",
      company: "Acme",
      location: "Leeds",
    });
    expect(await listSavedIndex(a.id)).toEqual([]);
    const updated = await updateSavedJob(a.id, job.id, { status: "applied" });
    expect(updated.clusterId).toBeNull();
  });

  it("allows saving a fresh job again after the old cluster is gone", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    await saveJob(a.id, { clusterId: c.id });
    await db().job.deleteMany({ where: { clusterId: c.id } });
    await db().jobCluster.delete({ where: { id: c.id } });
    const c2 = await createCluster("Dev", "Acme");
    expect((await saveJob(a.id, { clusterId: c2.id })).created).toBe(true);
    expect(await db().savedJob.count()).toBe(2);
  });

  it("removes a user's saved jobs when the user is deleted", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    await saveJob(a.id, { clusterId: c.id });
    await db().user.delete({ where: { id: a.id } });
    expect(await db().savedJob.count()).toBe(0);
  });
});

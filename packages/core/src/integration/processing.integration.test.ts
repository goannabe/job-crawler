import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { cleanupEmptyClusters, processRawBatch, reprocessStored } from "../pipeline";
import {
  addRaw,
  createSource,
  db,
  disconnect,
  ghPayload,
  leverPayload,
  resetDb,
  seedFixtureJobs,
  silent,
} from "./helpers";

describe("processRawBatch", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("turns raw payloads into jobs and skips non-UK postings", async () => {
    const { result } = await seedFixtureJobs();
    expect(result).toMatchObject({ processed: 4, skipped: 1 });

    const jobs = await db().job.findMany({ orderBy: { id: "asc" } });
    expect(jobs).toHaveLength(4);
    const gh = jobs.find((j) => j.sourceJobId === "1001")!;
    expect(gh.title).toBe("Senior Backend Engineer");
    expect(gh.company).toBe("Acme");
    expect(gh.city).toBe("London");
    expect(gh.rawJobId).not.toBeNull();
    expect(gh.firstSeenAt).toBeInstanceOf(Date);
    expect(await db().job.count({ where: { sourceJobId: "2003" } })).toBe(0);
  });

  it("merges the same job from two sources into one cluster", async () => {
    await seedFixtureJobs();
    const gh = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });
    const lever = await db().job.findFirstOrThrow({ where: { sourceJobId: "lever-aaa" } });
    expect(gh.sourceId).not.toBe(lever.sourceId);
    expect(gh.clusterId).not.toBeNull();
    expect(gh.clusterId).toBe(lever.clusterId);
    expect(gh.dedupeKey).toBe(lever.dedupeKey);

    expect(await db().job.count()).toBe(4);
    expect(await db().jobCluster.count()).toBe(3);
  });

  it("keeps one cluster when the same payload is processed twice", async () => {
    const { ids } = await seedFixtureJobs();
    const before = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });
    await processRawBatch(null, ids, silent);
    const after = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });

    expect(await db().job.count()).toBe(4);
    expect(await db().jobCluster.count()).toBe(3);
    expect(after.id).toBe(before.id);
    expect(after.clusterId).toBe(before.clusterId);
    expect(after.firstSeenAt).toEqual(before.firstSeenAt);
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());
  });

  it("updates the job in place when a newer payload arrives", async () => {
    const { acmeGh } = await seedFixtureJobs();
    const before = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });
    const rawId = await addRaw(
      acmeGh.id,
      "1001",
      ghPayload({ title: "Staff Backend Engineer" }),
      "hash-1001-v2",
    );
    await processRawBatch(null, [rawId], silent);

    const after = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });
    expect(after.id).toBe(before.id);
    expect(after.title).toBe("Staff Backend Engineer");
    expect(after.clusterId).not.toBe(before.clusterId);
    expect(await db().job.count()).toBe(4);
  });

  it("deletes an existing job when its payload no longer qualifies", async () => {
    const { acmeGh } = await seedFixtureJobs();
    const rawId = await addRaw(
      acmeGh.id,
      "1001",
      ghPayload({ location: { name: "Berlin, Germany" } }),
      "hash-1001-berlin",
    );
    const res = await processRawBatch(null, [rawId], silent);
    expect(res).toMatchObject({ processed: 0, skipped: 1 });
    expect(await db().job.count({ where: { sourceJobId: "1001" } })).toBe(0);
  });

  it("survives the same posting being processed by concurrent calls", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const rawId = await addRaw(source.id, "1", ghPayload({ id: 1 }));
    const results = await Promise.all(
      Array.from({ length: 8 }, () => processRawBatch(null, [rawId], silent)),
    );
    expect(results.every((r) => r.processed === 1 && r.skipped === 0)).toBe(true);
    expect(await db().job.count()).toBe(1);
    expect(await db().jobCluster.count()).toBe(1);
  });

  it("survives two versions of the same posting being processed concurrently", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const titles = ["Senior Backend Engineer", "Platform Engineer"];
    const rawIds: number[] = [];
    for (let i = 0; i < 10; i++) {
      for (const [v, title] of titles.entries()) {
        rawIds.push(
          await addRaw(source.id, `r${i}`, ghPayload({ id: i, title }), `hash-r${i}-v${v}`),
        );
      }
    }
    const results = await Promise.all(rawIds.map((id) => processRawBatch(null, [id], silent)));
    expect(results.every((r) => r.processed === 1 && r.skipped === 0)).toBe(true);
    const jobs = await db().job.findMany();
    expect(jobs).toHaveLength(10);
    expect(jobs.every((j) => titles.includes(j.title))).toBe(true);
  });

  it("adds to the run counters when a run id is given", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const run = await db().crawlRun.create({ data: { sourceId: source.id } });
    const good = await addRaw(source.id, "1", ghPayload({ id: 1 }));
    const bad = await addRaw(source.id, "2", ghPayload({ id: 2, location: { name: "Paris" } }));
    await processRawBatch(run.id, [good, bad], silent);
    await processRawBatch(run.id, [good], silent);

    const updated = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(updated.processed).toBe(2);
    expect(updated.skipped).toBe(1);
  });
});

describe("reprocessStored", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("rebuilds jobs from the latest raw row per posting", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    await addRaw(
      source.id,
      "1",
      ghPayload({ id: 1, title: "Old Title" }),
      "h1",
      new Date("2026-12-01T00:00:00Z"),
    );
    await addRaw(
      source.id,
      "1",
      ghPayload({ id: 1, title: "New Title" }),
      "h2",
      new Date("2026-12-02T00:00:00Z"),
    );

    const res = await reprocessStored(undefined, silent);
    expect(res).toMatchObject({ processed: 1, skipped: 0 });
    const jobs = await db().job.findMany();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.title).toBe("New Title");
  });

  it("removes jobs that no longer qualify and the clusters they leave empty", async () => {
    const { beta } = await seedFixtureJobs();
    expect(await db().jobCluster.count()).toBe(3);

    await db().rawJob.updateMany({
      where: { sourceId: beta.id, sourceJobId: "2001" },
      data: {
        payload: ghPayload({ id: 2001, location: { name: "Sydney, Australia" } }),
      },
    });

    const res = await reprocessStored(undefined, silent);
    expect(res.processed).toBe(3);
    expect(await db().job.count({ where: { sourceJobId: "2001" } })).toBe(0);
    expect(await db().job.count()).toBe(3);
    expect(await db().jobCluster.count()).toBe(2);
    expect(await db().job.count({ where: { clusterId: null } })).toBe(0);
  });

  it("limits the replay to one source when given a source id", async () => {
    const { acmeLever, beta } = await seedFixtureJobs();
    await db().job.deleteMany({});
    const res = await reprocessStored(acmeLever.id, silent);
    expect(res.processed).toBe(1);
    expect(await db().job.count({ where: { sourceId: beta.id } })).toBe(0);
    expect(await db().job.count()).toBe(1);
  });

  it("leaves other clusters alone when a merged posting disappears", async () => {
    const { acmeLever } = await seedFixtureJobs();
    await db().rawJob.updateMany({
      where: { sourceId: acmeLever.id },
      data: { payload: leverPayload({ country: "US", categories: { location: "Austin, TX" } }) },
    });
    await reprocessStored(undefined, silent);
    const cluster = await db().jobCluster.findMany({ include: { jobs: true } });
    expect(cluster).toHaveLength(3);
    expect(cluster.every((c) => c.jobs.length === 1)).toBe(true);
  });
});

describe("cleanupEmptyClusters", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("deletes only clusters without jobs", async () => {
    await seedFixtureJobs();
    await db().jobCluster.create({ data: { dedupeKey: "orphan|one|london" } });
    expect(await db().jobCluster.count()).toBe(4);
    expect(await cleanupEmptyClusters()).toBe(1);
    expect(await db().jobCluster.count()).toBe(3);
  });
});

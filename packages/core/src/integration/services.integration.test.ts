import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import {
  getJob,
  getStats,
  listRuns,
  listSources,
  searchJobs as search,
  updateCrawlSettings,
} from "../services";
import { createSource, db, disconnect, resetDb, seedFixtureJobs, staleDate } from "./helpers";

const searchJobs = async (p: Parameters<typeof search>[0]) => {
  const res = await search(p);
  return { results: res.data, total: res.total, page: res.page, pageSize: res.pageSize };
};

describe("searchJobs", () => {
  beforeAll(async () => {
    await resetDb();
    await seedFixtureJobs();
  });
  afterAll(disconnect);

  const titles = (r: { results: { title: string }[] }) => r.results.map((x) => x.title).sort();

  it("returns one row per cluster with every source listed", async () => {
    const res = await searchJobs({});
    expect(res.total).toBe(3);
    expect(res.results).toHaveLength(3);
    expect(new Set(res.results.map((r) => r.clusterId)).size).toBe(3);

    const merged = res.results.find((r) => r.title === "Senior Backend Engineer")!;
    expect(merged.listingCount).toBe(2);
    expect(merged.sources).toEqual([
      { type: "greenhouse", name: "greenhouse-acme", count: 1, hidden: false },
      { type: "lever", name: "lever-acme", count: 1, hidden: false },
    ]);
    expect(merged).not.toHaveProperty("listings");
  });

  it("picks the posting with the longest description as the representative", async () => {
    const res = await searchJobs({ q: "Backend" });
    const row = res.results[0]!;
    const lever = await db().job.findFirstOrThrow({ where: { sourceJobId: "lever-aaa" } });
    expect(row.jobId).toBe(lever.id);
    expect(row.salaryMin).toBe(70000);
    expect(row.salaryPeriod).toBe("year");
    expect(row.remote).toBe("hybrid");
    expect(row.employmentType).toBe("full_time");
    expect(row.postedAt).toBeInstanceOf(Date);
    expect(row.snippet?.length).toBeLessThanOrEqual(280);
  });

  it("filters by keyword across title, company and category", async () => {
    expect(titles(await searchJobs({ q: "frontend" }))).toEqual(["Frontend Developer"]);
    expect(titles(await searchJobs({ q: "beta ltd" }))).toEqual([
      "Data Analyst",
      "Frontend Developer",
    ]);
    expect((await searchJobs({ q: "nothing-matches-this" })).total).toBe(0);
  });

  it("treats LIKE wildcards in the query as plain text", async () => {
    expect((await searchJobs({ q: "%" })).total).toBe(0);
    expect((await searchJobs({ q: "100%_" })).total).toBe(0);
  });

  it("filters by location, remote, employment type and source type", async () => {
    expect(titles(await searchJobs({ location: "manchester" }))).toEqual(["Frontend Developer"]);
    expect(titles(await searchJobs({ remote: "remote" }))).toEqual(["Data Analyst"]);
    expect(titles(await searchJobs({ remote: "hybrid" }))).toEqual(["Senior Backend Engineer"]);
    expect(titles(await searchJobs({ employmentType: "full_time" }))).toEqual([
      "Senior Backend Engineer",
    ]);
    const lever = await searchJobs({ source: "lever" });
    expect(titles(lever)).toEqual(["Senior Backend Engineer"]);
    expect(lever.results[0]!.listingCount).toBe(2);
  });

  it("filters by minimum annual salary", async () => {
    expect(titles(await searchJobs({ salaryMin: 80000 }))).toEqual(["Senior Backend Engineer"]);
    expect(titles(await searchJobs({ salaryMin: 45000 }))).toEqual([
      "Data Analyst",
      "Senior Backend Engineer",
    ]);
    expect((await searchJobs({ salaryMin: 200000 })).total).toBe(0);
  });

  it("filters by posting age", async () => {
    const recent = await searchJobs({ postedWithinDays: 3650 });
    expect(recent.total).toBe(3);
    const none = await searchJobs({ postedWithinDays: 1 });
    expect(none.total).toBe(0);
  });

  it("sorts newest first by default and by salary on request", async () => {
    const newest = await searchJobs({});
    expect(newest.results.map((r) => r.title)).toEqual([
      "Data Analyst",
      "Senior Backend Engineer",
      "Frontend Developer",
    ]);
    const bySalary = await searchJobs({ sort: "salary" });
    expect(bySalary.results.map((r) => r.title)).toEqual([
      "Senior Backend Engineer",
      "Data Analyst",
      "Frontend Developer",
    ]);
  });

  it("paginates and reports the full total", async () => {
    const p1 = await searchJobs({ pageSize: 2, page: 1 });
    const p2 = await searchJobs({ pageSize: 2, page: 2 });
    expect(p1.total).toBe(3);
    expect(p1.results).toHaveLength(2);
    expect(p2.total).toBe(3);
    expect(p2.results).toHaveLength(1);
    const ids = [...p1.results, ...p2.results].map((r) => r.clusterId);
    expect(new Set(ids).size).toBe(3);
    const beyond = await searchJobs({ page: 999 });
    expect(beyond.results).toHaveLength(0);
    expect(beyond.total).toBe(3);
    expect(beyond.page).toBe(999);
    expect((await searchJobs({ page: 9, q: "nothing-matches-this" })).total).toBe(0);
    const capped = await searchJobs({ pageSize: 1000 });
    expect(capped.pageSize).toBe(100);
    expect(capped.results).toHaveLength(3);
  });

  describe("freshness", () => {
    beforeEach(async () => {
      await resetDb();
      await seedFixtureJobs();
    });

    it("hides postings not seen within the freshness window", async () => {
      await db().job.updateMany({
        where: { sourceJobId: "2001" },
        data: { lastSeenAt: staleDate() },
      });
      expect(titles(await searchJobs({}))).not.toContain("Frontend Developer");
    });

    it("keeps a cluster visible while any of its postings is fresh", async () => {
      await db().job.updateMany({
        where: { sourceJobId: "1001" },
        data: { lastSeenAt: staleDate() },
      });
      const res = await searchJobs({ q: "Backend" });
      expect(res.total).toBe(1);
      expect(res.results[0]!.listingCount).toBe(2);
    });

    it("hides expired postings", async () => {
      await db().job.updateMany({
        where: { sourceJobId: "2002" },
        data: { expiresAt: new Date(Date.now() - 86_400_000) },
      });
      expect(titles(await searchJobs({}))).not.toContain("Data Analyst");
    });
  });
});

describe("read queries", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(disconnect);

  it("getJob returns every posting in a cluster, longest description first", async () => {
    await seedFixtureJobs();
    const gh = await db().job.findFirstOrThrow({ where: { sourceJobId: "1001" } });
    const cluster = await getJob(gh.clusterId!);
    expect(cluster?.dedupeKey).toBe(gh.dedupeKey);
    expect(cluster?.jobs.map((j) => j.sourceType)).toEqual(["lever", "greenhouse"]);
    expect(cluster?.jobs[0]).toMatchObject({
      sourceName: "lever-acme",
      salaryMax: 90000,
      category: "Engineering",
    });
    expect(await getJob(987654)).toBeNull();
  });

  it("listSources reports job counts and the latest run", async () => {
    const { acmeGh, beta } = await seedFixtureJobs();
    await db().crawlRun.create({ data: { sourceId: acmeGh.id, status: "succeeded" } });
    await db().crawlRun.create({
      data: {
        sourceId: acmeGh.id,
        status: "failed",
        error: "boom",
        createdAt: new Date(Date.now() + 1000),
      },
    });
    const list = await listSources();
    expect(list).toHaveLength(3);
    const byKey = Object.fromEntries(list.map((s) => [s.key, s]));
    expect(byKey["greenhouse-acme"]).toMatchObject({
      jobCount: 1,
      lastRunStatus: "failed",
      lastRunError: "boom",
      type: "greenhouse",
    });
    expect(byKey["greenhouse-beta"]).toMatchObject({
      id: beta.id,
      jobCount: 2,
      lastRunStatus: null,
    });
    expect(list.map((s) => s.type)).toEqual(["greenhouse", "greenhouse", "lever"]);
  });

  it("listRuns returns newest runs first with the source name", async () => {
    const { acmeGh } = await seedFixtureJobs();
    await db().crawlRun.create({
      data: {
        sourceId: acmeGh.id,
        status: "succeeded",
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    });
    await db().crawlRun.create({
      data: { sourceId: acmeGh.id, status: "failed", createdAt: new Date("2026-12-02T00:00:00Z") },
    });
    const first = await listRuns({ pageSize: 1 });
    expect(first.data).toHaveLength(1);
    expect(first.total).toBe(2);
    expect(first.data[0]).toMatchObject({ status: "failed", sourceName: "greenhouse-acme" });
    expect((await listRuns({ pageSize: 1, page: 2 })).data[0]?.status).toBe("succeeded");
    expect((await listRuns()).data).toHaveLength(2);
    const onlyFailed = await listRuns({ status: "failed" });
    expect(onlyFailed.total).toBe(1);
    expect(onlyFailed.data[0]?.status).toBe("failed");
  });

  it("getStats counts jobs, clusters, duplicates and sources of enabled providers", async () => {
    await seedFixtureJobs();
    await updateCrawlSettings({ providers: { greenhouse: true, lever: true } });
    expect(await getStats()).toEqual({ jobs: 4, clusters: 3, duplicates: 1, sources: 3 });
    await updateCrawlSettings({ providers: { lever: false } });
    expect(await getStats()).toEqual({ jobs: 4, clusters: 3, duplicates: 1, sources: 2 });
    await updateCrawlSettings({ providers: { lever: true } });
  });
});

describe("search result source summary", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(disconnect);

  it("counts listings per source for a cluster fed by one source many times", async () => {
    const reed = await createSource("reed-software", "reed", {});
    for (let i = 1; i <= 5; i++) {
      await db().jobCluster.upsert({
        where: { dedupeKey: "acme|trainee|uk" },
        create: { dedupeKey: "acme|trainee|uk" },
        update: {},
      });
      const cluster = await db().jobCluster.findUniqueOrThrow({
        where: { dedupeKey: "acme|trainee|uk" },
      });
      await db().job.create({
        data: {
          sourceId: reed.id,
          sourceJobId: `r${i}`,
          clusterId: cluster.id,
          url: `https://reed.example/${i}`,
          title: "Trainee",
          titleNormalized: "trainee",
          company: "Acme",
          companyNormalized: "acme",
          dedupeKey: "acme|trainee|uk",
          contentHash: `h${i}`,
          locationRaw: `Town ${i}`,
        },
      });
    }
    const res = await search({});
    expect(res.total).toBe(1);
    expect(res.data[0]!.listingCount).toBe(5);
    expect(res.data[0]!.sources).toEqual([
      { type: "reed", name: "reed-software", count: 5, hidden: false },
    ]);
    const detail = await getJob(res.data[0]!.clusterId);
    expect(detail?.jobs).toHaveLength(5);
  });
});

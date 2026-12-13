import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { processRawBatch, reprocessStored } from "../pipeline";
import { ADMIN_SCOPE, PUBLIC_SCOPE, searchJobs } from "../services";
import type { RoleCategory } from "../types";
import { addRaw, createSource, db, disconnect, ghPayload, resetDb, silent } from "./helpers";

beforeEach(resetDb);
afterAll(disconnect);

const TITLES: [string, RoleCategory][] = [
  ["Senior Backend Engineer", "software_engineering"],
  ["DevOps Engineer - London", "software_engineering"],
  ["Engineering Manager", "software_engineering"],
  ["Sales Engineer", "other"],
  ["Technical Recruiter", "other"],
  ["Electrical Engineer", "other"],
  ["Product Manager", "other"],
];

async function seedTitles() {
  const source = await createSource("greenhouse-acme", "greenhouse", {
    boardToken: "acme",
    companyName: "Acme",
  });
  const ids: number[] = [];
  for (const [i, [title]] of TITLES.entries())
    ids.push(await addRaw(source.id, `r${i}`, ghPayload({ id: i, title })));
  return { source, ids };
}

async function categoriesByTitle() {
  const jobs = await db().job.findMany();
  return Object.fromEntries(jobs.map((j) => [j.title, j.roleCategory]));
}

describe("role category in the pipeline", () => {
  it("sets the category on every processed job", async () => {
    const { ids } = await seedTitles();
    const res = await processRawBatch(null, ids, silent);
    expect(res.processed).toBe(TITLES.length);
    expect(await categoriesByTitle()).toEqual(Object.fromEntries(TITLES));
  });

  it("classifies on the cleaned title, ignoring location and pay noise", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const id = await addRaw(
      source.id,
      "noisy",
      ghPayload({ id: 77, title: "Sales Manager - £50k - London (Hybrid)" }),
    );
    await processRawBatch(null, [id], silent);
    expect((await db().job.findFirstOrThrow()).roleCategory).toBe("other");
  });

  it("defaults to other for rows inserted without a category", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const row = await db().job.create({
      data: {
        sourceId: source.id,
        sourceJobId: "plain",
        url: "https://example.com/plain",
        title: "Backend Engineer",
        titleNormalized: "backend engineer",
        company: "Acme",
        companyNormalized: "acme",
        dedupeKey: "acme|backend engineer|uk",
        contentHash: "plain",
      },
    });
    expect(row.roleCategory).toBe("other");
  });
});

describe("source type and generic engineering leadership", () => {
  it("counts a plain Engineering Manager on a company board but not on Reed", async () => {
    const gh = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    const reed = await createSource("reed-software", "reed", {});
    const a = await addRaw(gh.id, "em1", ghPayload({ id: 1, title: "Engineering Manager" }));
    const b = await addRaw(reed.id, "em2", {
      jobId: 2,
      jobTitle: "Engineering Manager",
      employerName: "Acme",
      locationName: "London",
      jobUrl: "https://reed.example/2",
      jobDescription: "Run the factory floor and maintenance team.",
    });
    await processRawBatch(null, [a, b], silent);
    const jobs = await db().job.findMany({ include: { source: true } });
    const byType = Object.fromEntries(jobs.map((j) => [j.source.type, j.roleCategory]));
    expect(byType.greenhouse).toBe("software_engineering");
    expect(byType.reed).toBe("other");
  });
});

describe("reprocess backfills the category", () => {
  it("leaves lastSeenAt, updatedAt and firstSeenAt untouched", async () => {
    const { ids } = await seedTitles();
    await processRawBatch(null, ids, silent);
    const old = new Date("2026-10-01T00:00:00Z");
    await db().job.updateMany({
      data: { lastSeenAt: old, updatedAt: old, firstSeenAt: old, roleCategory: "other" },
    });
    await reprocessStored(undefined, silent);
    const jobs = await db().job.findMany();
    expect(jobs).toHaveLength(TITLES.length);
    for (const j of jobs) {
      expect(j.lastSeenAt).toEqual(old);
      expect(j.updatedAt).toEqual(old);
      expect(j.firstSeenAt).toEqual(old);
    }
    expect(jobs.filter((j) => j.roleCategory === "software_engineering")).toHaveLength(3);
  });

  it("dates a job it has to recreate from the raw fetch time", async () => {
    const { ids } = await seedTitles();
    await processRawBatch(null, ids, silent);
    await db().job.deleteMany({});
    await reprocessStored(undefined, silent);
    const raw = await db().rawJob.findFirstOrThrow({ orderBy: { id: "asc" } });
    const job = await db().job.findFirstOrThrow({ where: { sourceJobId: raw.sourceJobId } });
    expect(job.lastSeenAt).toEqual(raw.fetchedAt);
  });

  it("keeps a posting that left its source out of the fresh list", async () => {
    const { ids } = await seedTitles();
    await processRawBatch(null, ids, silent);
    const stale = new Date(Date.now() - 90 * 86_400_000);
    await db().job.updateMany({ data: { lastSeenAt: stale } });
    await reprocessStored(undefined, silent);
    const res = await searchJobs({ category: "software_engineering" }, ADMIN_SCOPE);
    expect(res.total).toBe(0);
  });

  it("rewrites the category on existing jobs whose payload did not change", async () => {
    const { ids } = await seedTitles();
    await processRawBatch(null, ids, silent);
    const rawBefore = await db().rawJob.count();

    await db().job.updateMany({ data: { roleCategory: "other" } });
    expect(await db().job.count({ where: { roleCategory: "software_engineering" } })).toBe(0);

    const res = await reprocessStored(undefined, silent);
    expect(res).toMatchObject({ processed: TITLES.length, skipped: 0 });
    expect(await categoriesByTitle()).toEqual(Object.fromEntries(TITLES));
    expect(await db().rawJob.count()).toBe(rawBefore);
  });

  it("limits the backfill to one source", async () => {
    const { source, ids } = await seedTitles();
    await processRawBatch(null, ids, silent);
    const other = await createSource("greenhouse-beta", "greenhouse", {
      boardToken: "beta",
      companyName: "Beta",
    });
    const betaRaw = await addRaw(
      other.id,
      "b1",
      ghPayload({ id: 900, title: "Platform Engineer" }),
    );
    await processRawBatch(null, [betaRaw], silent);
    await db().job.updateMany({ data: { roleCategory: "other" } });

    await reprocessStored(source.id, silent);
    expect(
      await db().job.count({
        where: { sourceId: source.id, roleCategory: "software_engineering" },
      }),
    ).toBe(3);
    expect(await db().job.count({ where: { sourceId: other.id, roleCategory: "other" } })).toBe(1);
  });
});

let seq = 0;

async function posting(
  sourceId: number,
  clusterId: number,
  title: string,
  roleCategory: RoleCategory,
  over: { description?: string; postedAt?: Date } = {},
) {
  seq += 1;
  return db().job.create({
    data: {
      sourceId,
      sourceJobId: `rc-${seq}`,
      clusterId,
      url: `https://example.com/rc/${seq}`,
      title,
      titleNormalized: title.toLowerCase(),
      company: "Acme",
      companyNormalized: "acme",
      locationRaw: "London",
      city: "London",
      description: over.description ?? "short",
      roleCategory,
      postedAt: over.postedAt ?? new Date(),
      dedupeKey: `k-${clusterId}`,
      contentHash: `h-${seq}`,
    },
  });
}

async function cluster() {
  seq += 1;
  return db().jobCluster.create({ data: { dedupeKey: `rc-cluster-${seq}` } });
}

async function world() {
  const open = await db().source.create({
    data: { key: "gh-open", name: "gh-open", type: "greenhouse", config: {} },
  });
  const hidden = await db().source.create({
    data: { key: "apify", name: "apify", type: "apify", config: {}, publicVisible: false },
  });
  const se = await cluster();
  await posting(open.id, se.id, "Backend Engineer", "software_engineering");
  const notSe = await cluster();
  await posting(open.id, notSe.id, "Account Executive", "other");
  const mixed = await cluster();
  await posting(open.id, mixed.id, "Sales Engineer", "other", { description: "x".repeat(300) });
  await posting(hidden.id, mixed.id, "Software Engineer", "software_engineering", {
    description: "short",
  });
  const hiddenSe = await cluster();
  await posting(hidden.id, hiddenSe.id, "DevOps Engineer", "software_engineering");
  return { open, hidden, se, notSe, mixed, hiddenSe };
}

describe("searchJobs category filter", () => {
  it("returns only matching clusters and an accurate total", async () => {
    const w = await world();
    const se = await searchJobs({ category: "software_engineering" }, ADMIN_SCOPE);
    expect(se.data.map((r) => r.clusterId).sort()).toEqual(
      [w.se.id, w.mixed.id, w.hiddenSe.id].sort(),
    );
    expect(se.total).toBe(3);
    expect(se.data.every((r) => r.roleCategory === "software_engineering")).toBe(true);

    const other = await searchJobs({ category: "other" }, ADMIN_SCOPE);
    expect(other.data.map((r) => r.clusterId).sort()).toEqual([w.notSe.id, w.mixed.id].sort());
    expect(other.total).toBe(2);
  });

  it("returns everything when no category is given", async () => {
    await world();
    const all = await searchJobs({}, ADMIN_SCOPE);
    expect(all.total).toBe(4);
    expect(all.data.map((r) => r.roleCategory).sort()).toEqual([
      "other",
      "other",
      "software_engineering",
      "software_engineering",
    ]);
  });

  it("lists a mixed cluster under each category and picks the representative from a matching posting", async () => {
    const w = await world();
    const se = await searchJobs({ category: "software_engineering" }, ADMIN_SCOPE);
    const seRow = se.data.find((r) => r.clusterId === w.mixed.id)!;
    expect(seRow.title).toBe("Software Engineer");
    expect(seRow.listingCount).toBe(2);

    const other = await searchJobs({ category: "other" }, ADMIN_SCOPE);
    const otherRow = other.data.find((r) => r.clusterId === w.mixed.id)!;
    expect(otherRow.title).toBe("Sales Engineer");
    expect(otherRow.listingCount).toBe(2);
  });

  it("applies the source visibility scope together with the category", async () => {
    const w = await world();
    const pub = await searchJobs({ category: "software_engineering" }, PUBLIC_SCOPE);
    expect(pub.data.map((r) => r.clusterId)).toEqual([w.se.id]);
    expect(pub.total).toBe(1);
    expect(JSON.stringify(pub)).not.toContain("DevOps");
    expect(JSON.stringify(pub)).not.toContain("Software Engineer");

    const publicOther = await searchJobs({ category: "other" }, PUBLIC_SCOPE);
    expect(publicOther.data.map((r) => r.clusterId).sort()).toEqual(
      [w.notSe.id, w.mixed.id].sort(),
    );
    const mixedRow = publicOther.data.find((r) => r.clusterId === w.mixed.id)!;
    expect(mixedRow.listingCount).toBe(1);
    expect(mixedRow.sources.every((s) => !s.hidden)).toBe(true);

    const admin = await searchJobs({ category: "software_engineering" }, ADMIN_SCOPE);
    expect(admin.total).toBe(3);
    expect(admin.data.some((r) => r.sources.some((s) => s.hidden))).toBe(true);
  });

  it("combines with the other filters", async () => {
    await world();
    expect(
      (await searchJobs({ category: "software_engineering", q: "devops" }, ADMIN_SCOPE)).total,
    ).toBe(1);
    expect(
      (await searchJobs({ category: "software_engineering", q: "devops" }, PUBLIC_SCOPE)).total,
    ).toBe(0);
    expect(
      (await searchJobs({ category: "software_engineering", source: "apify" }, ADMIN_SCOPE)).total,
    ).toBe(2);
    expect(
      (await searchJobs({ category: "software_engineering", source: "apify" }, PUBLIC_SCOPE)).total,
    ).toBe(0);
  });

  it("keeps totals and pages correct while other-category and hidden clusters sit between matches", async () => {
    const open = await db().source.create({
      data: { key: "gh-open", name: "gh-open", type: "greenhouse", config: {} },
    });
    const hidden = await db().source.create({
      data: { key: "apify", name: "apify", type: "apify", config: {}, publicVisible: false },
    });
    const base = Date.now();
    for (let i = 0; i < 7; i++) {
      const a = await cluster();
      await posting(open.id, a.id, `Engineer ${i}`, "software_engineering", {
        postedAt: new Date(base - i * 3 * 60_000),
      });
      const b = await cluster();
      await posting(open.id, b.id, `Sales ${i}`, "other", {
        postedAt: new Date(base - (i * 3 + 1) * 60_000),
      });
      const c = await cluster();
      await posting(hidden.id, c.id, `Hidden engineer ${i}`, "software_engineering", {
        postedAt: new Date(base - (i * 3 + 2) * 60_000),
      });
    }
    const params = { category: "software_engineering" as const, pageSize: 3 };
    const pages = [
      await searchJobs({ ...params, page: 1 }, PUBLIC_SCOPE),
      await searchJobs({ ...params, page: 2 }, PUBLIC_SCOPE),
      await searchJobs({ ...params, page: 3 }, PUBLIC_SCOPE),
      await searchJobs({ ...params, page: 4 }, PUBLIC_SCOPE),
    ];
    expect(pages.map((p) => p.total)).toEqual([7, 7, 7, 7]);
    expect(pages.flatMap((p) => p.data.map((r) => r.title))).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((i) => `Engineer ${i}`),
    );
    expect(
      (await searchJobs({ category: "software_engineering", pageSize: 50 }, ADMIN_SCOPE)).total,
    ).toBe(14);
    expect((await searchJobs({ category: "other", pageSize: 50 }, PUBLIC_SCOPE)).total).toBe(7);
  });
});

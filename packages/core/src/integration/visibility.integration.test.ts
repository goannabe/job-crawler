import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { NotFoundError } from "../errors";
import { seedSources } from "../seed";
import { SEED_SOURCES } from "../seed-data";
import {
  ADMIN_SCOPE,
  deleteSavedJob,
  getJob,
  getStats,
  listSavedIndex,
  listBoardSavedJobs,
  listSavedJobs,
  listSourceFilterOptions,
  listSources,
  PUBLIC_SCOPE,
  saveJob,
  searchJobs,
  setSourceVisibility,
  updateSavedJob,
} from "../services";
import { createUser, db, disconnect, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(disconnect);

type SourceKind = "greenhouse" | "lever" | "apify" | "reed";

async function source(key: string, type: SourceKind, publicVisible = true) {
  return db().source.create({ data: { key, name: key, type, config: {}, publicVisible } });
}

let seq = 0;

async function posting(
  sourceId: number,
  clusterId: number,
  over: {
    title?: string;
    company?: string;
    description?: string;
    city?: string;
    salaryMin?: number;
    postedAt?: Date;
  } = {},
) {
  seq += 1;
  return db().job.create({
    data: {
      sourceId,
      sourceJobId: `p-${seq}`,
      clusterId,
      url: `https://example.com/${seq}`,
      title: over.title ?? "Backend Engineer",
      titleNormalized: (over.title ?? "Backend Engineer").toLowerCase(),
      company: over.company ?? "Acme",
      companyNormalized: (over.company ?? "Acme").toLowerCase(),
      locationRaw: over.city ?? "London",
      city: over.city ?? "London",
      description: over.description ?? "short",
      salaryMin: over.salaryMin ?? null,
      salaryMax: over.salaryMin ?? null,
      salaryPeriod: over.salaryMin ? "year" : null,
      salaryCurrency: over.salaryMin ? "GBP" : null,
      salaryAnnualMin: over.salaryMin ?? null,
      salaryAnnualMax: over.salaryMin ?? null,
      postedAt: over.postedAt ?? new Date(),
      dedupeKey: `k-${clusterId}`,
      contentHash: `h-${seq}`,
    },
  });
}

async function cluster() {
  seq += 1;
  return db().jobCluster.create({ data: { dedupeKey: `cluster-${seq}` } });
}

async function world() {
  const open = await source("greenhouse-open", "greenhouse");
  const hidden = await source("apify", "apify", false);

  const visibleOnly = await cluster();
  await posting(open.id, visibleOnly.id, { title: "Visible Only" });

  const hiddenOnly = await cluster();
  await posting(hidden.id, hiddenOnly.id, { title: "Hidden Only" });

  const mixed = await cluster();
  await posting(open.id, mixed.id, {
    title: "Mixed Visible Title",
    company: "Open Co",
    description: "visible description",
    city: "Leeds",
    salaryMin: 50000,
  });
  await posting(hidden.id, mixed.id, {
    title: "Mixed Hidden Title",
    company: "Hidden Co",
    description: "a much longer hidden description that would win the representative pick",
    city: "Glasgow",
    salaryMin: 90000,
  });
  return { open, hidden, visibleOnly, hiddenOnly, mixed };
}

describe("searchJobs visibility", () => {
  it("never lists a cluster whose only postings are hidden, and counts only visible clusters", async () => {
    await world();
    const pub = await searchJobs({}, PUBLIC_SCOPE);
    expect(pub.data.map((r) => r.title).sort()).toEqual(["Mixed Visible Title", "Visible Only"]);
    expect(pub.total).toBe(2);
    const adm = await searchJobs({}, ADMIN_SCOPE);
    expect(adm.total).toBe(3);
  });

  it("defaults to the public scope", async () => {
    await world();
    expect((await searchJobs({})).total).toBe(2);
  });

  it("takes the representative of a mixed cluster from a visible posting", async () => {
    const w = await world();
    const pub = await searchJobs({}, PUBLIC_SCOPE);
    const row = pub.data.find((r) => r.clusterId === w.mixed.id)!;
    expect(row).toMatchObject({
      title: "Mixed Visible Title",
      company: "Open Co",
      city: "Leeds",
      salaryMin: 50000,
      listingCount: 1,
    });
    expect(row.snippet).toBe("visible description");
    expect(row.sources).toEqual([
      { type: "greenhouse", name: "greenhouse-open", count: 1, hidden: false },
    ]);
    expect(JSON.stringify(pub)).not.toContain("Hidden");
  });

  it("lets an admin see the full cluster with hidden sources flagged", async () => {
    const w = await world();
    const adm = await searchJobs({}, ADMIN_SCOPE);
    const row = adm.data.find((r) => r.clusterId === w.mixed.id)!;
    expect(row.title).toBe("Mixed Hidden Title");
    expect(row.listingCount).toBe(2);
    expect(row.sources).toEqual([
      { type: "apify", name: "apify", count: 1, hidden: true },
      { type: "greenhouse", name: "greenhouse-open", count: 1, hidden: false },
    ]);
  });

  it("filters hidden postings before picking one per cluster so filters apply to the visible one", async () => {
    await world();
    expect((await searchJobs({ q: "Hidden Co" }, PUBLIC_SCOPE)).total).toBe(0);
    expect((await searchJobs({ location: "Glasgow" }, PUBLIC_SCOPE)).total).toBe(0);
    expect((await searchJobs({ salaryMin: 80000 }, PUBLIC_SCOPE)).total).toBe(0);
    expect((await searchJobs({ q: "Hidden Co" }, ADMIN_SCOPE)).total).toBe(1);
    expect((await searchJobs({ location: "Leeds" }, PUBLIC_SCOPE)).total).toBe(1);
    expect((await searchJobs({ salaryMin: 40000 }, PUBLIC_SCOPE)).total).toBe(1);
  });

  it("does not match or count the hidden source through the source filter", async () => {
    await world();
    expect((await searchJobs({ source: "apify" }, PUBLIC_SCOPE)).total).toBe(0);
    expect((await searchJobs({ source: "apify" }, ADMIN_SCOPE)).total).toBe(2);
    expect((await searchJobs({ source: "greenhouse" }, PUBLIC_SCOPE)).total).toBe(2);
  });

  it("keeps totals and pages correct when many hidden clusters sit between visible ones", async () => {
    const open = await source("greenhouse-open", "greenhouse");
    const hidden = await source("apify", "apify", false);
    const base = Date.now();
    for (let i = 0; i < 7; i++) {
      const v = await cluster();
      await posting(open.id, v.id, {
        title: `Visible ${i}`,
        postedAt: new Date(base - i * 2 * 60_000),
      });
      const h = await cluster();
      await posting(hidden.id, h.id, {
        title: `Hidden ${i}`,
        postedAt: new Date(base - (i * 2 + 1) * 60_000),
      });
    }
    const first = await searchJobs({ pageSize: 3, page: 1 }, PUBLIC_SCOPE);
    const second = await searchJobs({ pageSize: 3, page: 2 }, PUBLIC_SCOPE);
    const third = await searchJobs({ pageSize: 3, page: 3 }, PUBLIC_SCOPE);
    const beyond = await searchJobs({ pageSize: 3, page: 4 }, PUBLIC_SCOPE);
    expect([first.total, second.total, third.total, beyond.total]).toEqual([7, 7, 7, 7]);
    expect(first.data.map((r) => r.title)).toEqual(["Visible 0", "Visible 1", "Visible 2"]);
    expect(second.data.map((r) => r.title)).toEqual(["Visible 3", "Visible 4", "Visible 5"]);
    expect(third.data.map((r) => r.title)).toEqual(["Visible 6"]);
    expect(beyond.data).toEqual([]);
    expect((await searchJobs({ pageSize: 50 }, ADMIN_SCOPE)).total).toBe(14);
  });

  it("follows a source being shown again", async () => {
    const w = await world();
    expect((await searchJobs({}, PUBLIC_SCOPE)).total).toBe(2);
    await setSourceVisibility(w.hidden.key, true);
    expect((await searchJobs({}, PUBLIC_SCOPE)).total).toBe(3);
    await setSourceVisibility(w.hidden.key, false);
    expect((await searchJobs({}, PUBLIC_SCOPE)).total).toBe(2);
  });
});

describe("getJob visibility", () => {
  it("is null for a cluster with no visible posting, and unchanged for admins", async () => {
    const w = await world();
    expect(await getJob(w.hiddenOnly.id, PUBLIC_SCOPE)).toBeNull();
    expect(await getJob(w.hiddenOnly.id)).toBeNull();
    const adm = await getJob(w.hiddenOnly.id, ADMIN_SCOPE);
    expect(adm?.jobs).toHaveLength(1);
    expect(adm?.jobs[0]).toMatchObject({ hidden: true, sourceName: "apify" });
  });

  it("returns only the visible postings of a mixed cluster to the public", async () => {
    const w = await world();
    const pub = await getJob(w.mixed.id, PUBLIC_SCOPE);
    expect(pub?.jobs.map((j) => j.title)).toEqual(["Mixed Visible Title"]);
    expect(pub?.jobs[0]?.hidden).toBe(false);
    expect(JSON.stringify(pub)).not.toContain("Hidden");
    const adm = await getJob(w.mixed.id, ADMIN_SCOPE);
    expect(adm?.jobs.map((j) => [j.sourceName, j.hidden])).toEqual([
      ["apify", true],
      ["greenhouse-open", false],
    ]);
  });
});

describe("getStats and filter options visibility", () => {
  it("counts only visible postings, clusters and sources for the public", async () => {
    await world();
    await db().crawlSettings.create({ data: { id: 1, providerApify: true } });
    expect(await getStats(PUBLIC_SCOPE)).toEqual({
      jobs: 2,
      clusters: 2,
      duplicates: 0,
      sources: 1,
    });
    expect(await getStats(ADMIN_SCOPE)).toEqual({
      jobs: 4,
      clusters: 3,
      duplicates: 1,
      sources: 2,
    });
  });

  it("lists only source types that have a visible source for the public", async () => {
    await world();
    await source("lever-x", "lever", false);
    expect(await listSourceFilterOptions(PUBLIC_SCOPE)).toEqual(["greenhouse"]);
    expect(await listSourceFilterOptions(ADMIN_SCOPE)).toEqual([
      "reed",
      "greenhouse",
      "lever",
      "jsonld",
      "apify",
    ]);
  });

  it("lists every source with its flag for the admin sources page", async () => {
    await world();
    const list = await listSources();
    expect(list.map((s) => [s.key, s.publicVisible])).toEqual([
      ["greenhouse-open", true],
      ["apify", false],
    ]);
  });
});

describe("saved jobs visibility", () => {
  it("hides a saved job whose only postings are hidden without deleting the row", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    const a = await saveJob(user.id, { clusterId: w.visibleOnly.id }, ADMIN_SCOPE);
    const b = await saveJob(user.id, { clusterId: w.hiddenOnly.id }, ADMIN_SCOPE);
    const c = await saveJob(user.id, { clusterId: w.mixed.id }, ADMIN_SCOPE);
    expect([a.created, b.created, c.created]).toEqual([true, true, true]);

    const pub = await listSavedJobs(user.id, {}, PUBLIC_SCOPE);
    expect(pub.total).toBe(2);
    expect(pub.data.map((j) => j.clusterId).sort()).toEqual([w.visibleOnly.id, w.mixed.id].sort());
    expect((await listSavedJobs(user.id, {}, ADMIN_SCOPE)).total).toBe(3);
    expect((await listBoardSavedJobs(user.id, PUBLIC_SCOPE)).total).toBe(2);
    expect((await listBoardSavedJobs(user.id, ADMIN_SCOPE)).total).toBe(3);
    expect(await db().savedJob.count()).toBe(3);
    expect((await listSavedIndex(user.id, PUBLIC_SCOPE)).map((r) => r.clusterId).sort()).toEqual(
      [w.visibleOnly.id, w.mixed.id].sort(),
    );
    expect(await listSavedIndex(user.id, ADMIN_SCOPE)).toHaveLength(3);
  });

  it("paginates and filters by status over visible rows only", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    await saveJob(user.id, { clusterId: w.hiddenOnly.id, status: "applied" }, ADMIN_SCOPE);
    await saveJob(user.id, { clusterId: w.visibleOnly.id, status: "applied" }, ADMIN_SCOPE);
    const page = await listSavedJobs(user.id, { status: "applied", pageSize: 1 }, PUBLIC_SCOPE);
    expect(page.total).toBe(1);
    expect(page.data).toHaveLength(1);
  });

  it("shows a mixed cluster to the public with the visible posting's fields", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    await saveJob(user.id, { clusterId: w.mixed.id }, ADMIN_SCOPE);
    const admin = await listSavedJobs(user.id, {}, ADMIN_SCOPE);
    expect(admin.data[0]).toMatchObject({ title: "Mixed Hidden Title", company: "Hidden Co" });
    const pub = await listSavedJobs(user.id, {}, PUBLIC_SCOPE);
    expect(pub.data[0]).toMatchObject({
      title: "Mixed Visible Title",
      company: "Open Co",
      location: "Leeds",
    });
  });

  it("brings the saved job back when the source is shown again", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    await saveJob(user.id, { clusterId: w.hiddenOnly.id }, ADMIN_SCOPE);
    expect((await listSavedJobs(user.id, {}, PUBLIC_SCOPE)).total).toBe(0);
    await setSourceVisibility("apify", true);
    expect((await listSavedJobs(user.id, {}, PUBLIC_SCOPE)).total).toBe(1);
  });

  it("refuses to save a hidden-only cluster for a non-admin and creates no row", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    await expect(saveJob(user.id, { clusterId: w.hiddenOnly.id })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await db().savedJob.count()).toBe(0);
  });

  it("does not return an existing saved hidden job to a non-admin who saves it again", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    await saveJob(user.id, { clusterId: w.hiddenOnly.id }, ADMIN_SCOPE);
    await expect(
      saveJob(user.id, { clusterId: w.hiddenOnly.id }, PUBLIC_SCOPE),
    ).rejects.toBeInstanceOf(NotFoundError);
    const again = await saveJob(user.id, { clusterId: w.hiddenOnly.id }, ADMIN_SCOPE);
    expect(again.created).toBe(false);
  });

  it("saves a mixed cluster for a non-admin using the visible posting", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    const { job } = await saveJob(user.id, { clusterId: w.mixed.id }, PUBLIC_SCOPE);
    expect(job).toMatchObject({ title: "Mixed Visible Title", company: "Open Co" });
  });

  it("does not let a non-admin update a hidden saved row, but still lets them delete it", async () => {
    const w = await world();
    const user = await createUser("a@example.com");
    const { job } = await saveJob(user.id, { clusterId: w.hiddenOnly.id }, ADMIN_SCOPE);
    await expect(
      updateSavedJob(user.id, job.id, { status: "applied" }, PUBLIC_SCOPE),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await db().savedJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("saved");
    expect((await updateSavedJob(user.id, job.id, { status: "applied" }, ADMIN_SCOPE)).status).toBe(
      "applied",
    );
    await deleteSavedJob(user.id, job.id);
    expect(await db().savedJob.count()).toBe(0);
  });
});

describe("setSourceVisibility", () => {
  it("updates the flag and reports an unknown key as not found", async () => {
    await world();
    expect(await setSourceVisibility("greenhouse-open", false)).toEqual({
      key: "greenhouse-open",
      publicVisible: false,
    });
    expect(
      (await db().source.findUniqueOrThrow({ where: { key: "greenhouse-open" } })).publicVisible,
    ).toBe(false);
    await expect(setSourceVisibility("nope", true)).rejects.toMatchObject({
      name: "NotFoundError",
      code: "source_not_found",
    });
  });
});

describe("source visibility defaults", () => {
  it("seeds the Apify source hidden and every other source visible", async () => {
    await seedSources(db());
    const rows = await db().source.findMany();
    expect(rows).toHaveLength(SEED_SOURCES.length);
    for (const row of rows) expect(row.publicVisible).toBe(row.type !== "apify");
  });

  it("keeps an admin's choice when the seed runs again", async () => {
    await seedSources(db());
    await setSourceVisibility("apify", true);
    await setSourceVisibility("greenhouse-monzo", false);
    await seedSources(db());
    const byKey = Object.fromEntries(
      (await db().source.findMany()).map((s) => [s.key, s.publicVisible]),
    );
    expect(byKey.apify).toBe(true);
    expect(byKey["greenhouse-monzo"]).toBe(false);
    expect(byKey["lever-octopus"]).toBe(true);
  });

  it("makes the column non-null with a default of true", async () => {
    const [col] = await db().$queryRaw<{ is_nullable: string; column_default: string }[]>`
      SELECT is_nullable, column_default FROM information_schema.columns
      WHERE table_name = 'sources' AND column_name = 'public_visible'`;
    expect(col).toEqual({ is_nullable: "NO", column_default: "true" });
    const plain = await db().source.create({
      data: { key: "plain", name: "plain", type: "lever", config: {} },
    });
    expect(plain.publicVisible).toBe(true);
  });

  it("hides existing Apify sources and leaves the others when the migration data step runs", async () => {
    await source("apify", "apify");
    await source("apify-second", "apify");
    await source("greenhouse-x", "greenhouse");
    const sql = readFileSync(
      join(
        __dirname,
        "../../prisma/migrations/20261213120000_source_public_visibility/migration.sql",
      ),
      "utf8",
    );
    const update = sql
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("UPDATE"));
    expect(update).toBeDefined();
    await db().$executeRawUnsafe(update!);
    const byKey = Object.fromEntries(
      (await db().source.findMany()).map((s) => [s.key, s.publicVisible]),
    );
    expect(byKey).toEqual({ apify: false, "apify-second": false, "greenhouse-x": true });
  });
});

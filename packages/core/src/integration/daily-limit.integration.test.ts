import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { getCrawlSettings, updateCrawlSettings } from "../services/crawl-settings";
import { claimAllowance, getUsage, londonDayStart, usedToday } from "../services/usage";
import { createSource, db, disconnect, resetDb } from "./helpers";

describe("usage today", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  async function run(
    sourceId: number,
    data: {
      fetched?: number;
      startedAt?: Date;
      status?: "succeeded" | "running" | "queued";
      createdAt?: Date;
    },
  ) {
    return db().crawlRun.create({
      data: { sourceId, status: data.status ?? "succeeded", ...data },
    });
  }

  it("sums fetched across a provider's boards and ignores other providers", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    const b = await createSource("gh-b", "greenhouse", {});
    const l = await createSource("lv-a", "lever", {});
    const now = new Date("2026-12-10T12:00:00Z");
    await run(a.id, { fetched: 30, startedAt: new Date("2026-12-10T08:00:00Z") });
    await run(b.id, { fetched: 20, startedAt: new Date("2026-12-10T09:00:00Z") });
    await run(l.id, { fetched: 99, startedAt: new Date("2026-12-10T09:00:00Z") });
    expect(await usedToday(db(), "greenhouse", now)).toBe(50);
    expect(await usedToday(db(), "lever", now)).toBe(99);
    expect(await usedToday(db(), "reed", now)).toBe(0);
  });

  it("counts a GMT day from 00:00 UTC", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    await run(a.id, { fetched: 10, startedAt: new Date("2026-12-09T23:59:59Z") });
    await run(a.id, { fetched: 7, startedAt: new Date("2026-12-10T00:00:00Z") });
    expect(await usedToday(db(), "greenhouse", new Date("2026-12-10T15:00:00Z"))).toBe(7);
    expect(await usedToday(db(), "greenhouse", new Date("2026-12-10T00:00:00Z"))).toBe(7);
  });

  it("counts a BST day from 23:00 UTC the evening before", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    await run(a.id, { fetched: 10, startedAt: new Date("2026-07-14T22:59:59Z") });
    await run(a.id, { fetched: 7, startedAt: new Date("2026-07-14T23:00:00Z") });
    await run(a.id, { fetched: 5, startedAt: new Date("2026-07-15T10:00:00Z") });
    const noon = new Date("2026-07-15T11:00:00Z");
    expect(await usedToday(db(), "greenhouse", noon)).toBe(12);
    expect(londonDayStart(noon).toISOString()).toBe("2026-07-14T23:00:00.000Z");
    const justAfterMidnight = new Date("2026-07-15T23:00:01Z");
    expect(await usedToday(db(), "greenhouse", justAfterMidnight)).toBe(0);
  });

  it("counts a run in progress by what it has fetched so far, however long it has been running", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    await run(a.id, {
      status: "running",
      fetched: 4,
      startedAt: new Date(),
      createdAt: new Date(Date.now() - 5 * 3_600_000),
    });
    await run(a.id, { status: "queued", fetched: 0, createdAt: new Date() });
    expect(await usedToday(db(), "greenhouse")).toBe(4);
  });

  it("getUsage reports used, limit, remaining and the next London midnight", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 100 } } });
    await run(a.id, { fetched: 120, startedAt: new Date() });
    const usage = await getUsage(await getCrawlSettings(), new Date("2026-12-10T12:00:00Z"));
    expect(usage.greenhouse.limit).toBe(100);
    expect(usage.greenhouse.remaining).toBe(0);
    expect(usage.reed).toMatchObject({ limit: 200, usedToday: 0, remaining: 200 });
    expect(usage.reed.resetsAt.toISOString()).toBe("2026-12-11T00:00:00.000Z");
  });
});

describe("claimAllowance under concurrency", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  const startRun = (sourceId: number) =>
    db().crawlRun.create({ data: { sourceId, status: "running", startedAt: new Date() } });

  it("never hands out more than the limit when several runs claim at once", async () => {
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 100 } } });
    const sources = await Promise.all(
      Array.from({ length: 6 }, (_, i) => createSource(`gh-${i}`, "greenhouse", {})),
    );
    const runs = await Promise.all(sources.map((s) => startRun(s.id)));
    const claims = await Promise.all(runs.map((r) => claimAllowance(r.id, "greenhouse", 30)));
    expect(claims.reduce((x, y) => x + y, 0)).toBe(100);
    expect(claims.every((c) => c >= 0 && c <= 30)).toBe(true);
    const stored = await db().crawlRun.findMany();
    expect(stored.reduce((x, r) => x + r.fetched, 0)).toBe(100);
  });

  it("lets sibling boards each take a share instead of the first taking everything", async () => {
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 100 } } });
    const [a, b] = await Promise.all([
      createSource("gh-a", "greenhouse", {}),
      createSource("gh-b", "greenhouse", {}),
    ]);
    const [ra, rb] = await Promise.all([startRun(a.id), startRun(b.id)]);
    expect(await claimAllowance(ra.id, "greenhouse", 10)).toBe(10);
    expect(await claimAllowance(rb.id, "greenhouse", 10)).toBe(10);
  });

  it("lets different providers claim independently", async () => {
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 10, lever: 10 } } });
    const g = await createSource("gh", "greenhouse", {});
    const l = await createSource("lv", "lever", {});
    const rg = await startRun(g.id);
    const rl = await startRun(l.id);
    expect(
      await Promise.all([
        claimAllowance(rg.id, "greenhouse", 50),
        claimAllowance(rl.id, "lever", 50),
      ]),
    ).toEqual([10, 10]);
  });

  it("counts earlier fetches and claims, and returns 0 once spent", async () => {
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 100 } } });
    const g = await createSource("gh", "greenhouse", {});
    await db().crawlRun.create({
      data: { sourceId: g.id, status: "succeeded", fetched: 30, startedAt: new Date() },
    });
    const mine = await startRun(g.id);
    expect(await claimAllowance(mine.id, "greenhouse", 50)).toBe(50);
    expect(await claimAllowance(mine.id, "greenhouse", 50)).toBe(20);
    expect(await claimAllowance(mine.id, "greenhouse", 50)).toBe(0);
    expect((await db().crawlRun.findUniqueOrThrow({ where: { id: mine.id } })).fetched).toBe(70);
  });
});

describe("migration carry-over", () => {
  afterAll(disconnect);

  const sql = readFileSync(
    path.resolve(
      __dirname,
      "../../prisma/migrations/20261210150000_daily_limits_per_provider/migration.sql",
    ),
    "utf8",
  );
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  async function migrate(oldValue: number) {
    class Rollback extends Error {}
    let out: Record<string, unknown> | undefined;
    await db()
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe("CREATE SCHEMA mig_scratch");
        await tx.$executeRawUnsafe("SET LOCAL search_path TO mig_scratch");
        await tx.$executeRawUnsafe(
          "CREATE TABLE crawl_runs (id serial PRIMARY KEY, fetched int NOT NULL DEFAULT 0)",
        );
        await tx.$executeRawUnsafe(
          "CREATE TABLE crawl_settings (id int PRIMARY KEY, max_results_per_run int NOT NULL DEFAULT 500, schedule_cron text NOT NULL DEFAULT '0 6 * * 1,4')",
        );
        await tx.$executeRawUnsafe(
          `INSERT INTO crawl_settings (id, max_results_per_run, schedule_cron) VALUES (1, ${oldValue}, '0 8 * * *')`,
        );
        for (const s of statements) await tx.$executeRawUnsafe(s);
        const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
          "SELECT * FROM crawl_settings",
        );
        out = rows[0];
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    return out!;
  }

  it("carries the old global limit over to reed and gives the others their defaults", async () => {
    const row = await migrate(321);
    expect(row).toMatchObject({
      daily_max_reed: 321,
      daily_max_greenhouse: 500,
      daily_max_lever: 500,
      daily_max_jsonld: 200,
      schedule_cron: "0 8 * * *",
      id: 1,
    });
    expect(row).not.toHaveProperty("max_results_per_run");
  });

  it("clamps an old value above the ceiling", async () => {
    expect((await migrate(5000)).daily_max_reed).toBe(1000);
  });
});

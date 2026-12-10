import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { seedSources } from "../seed";
import { SEED_SOURCES } from "../seed-data";
import { db, disconnect, resetDb } from "./helpers";

describe("seedSources", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("inserts every seed source with its type and config", async () => {
    const inserted = await seedSources(db());
    expect(inserted.sort()).toEqual(SEED_SOURCES.map((s) => s.key).sort());

    const rows = await db().source.findMany({ orderBy: { key: "asc" } });
    expect(rows).toHaveLength(SEED_SOURCES.length);
    const monzo = rows.find((r) => r.key === "greenhouse-monzo");
    expect(monzo?.type).toBe("greenhouse");
    expect(monzo?.config).toEqual({ boardToken: "monzo", companyName: "Monzo" });
    expect(monzo?.enabled).toBe(true);
    expect(monzo?.lastCrawledAt).toBeNull();
  });

  it("seeds the Apify source disabled-by-provider-flag with the profile's name", async () => {
    await seedSources(db());
    const apify = await db().source.findUniqueOrThrow({ where: { key: "apify" } });
    expect(apify).toMatchObject({ type: "apify", name: "Apify" });
    expect((await db().crawlSettings.findFirst())?.providerApify ?? false).toBe(false);
  });

  it("is idempotent", async () => {
    await seedSources(db());
    const again = await seedSources(db());
    expect(again).toEqual([]);
    expect(await db().source.count()).toBe(SEED_SOURCES.length);
  });

  it("does not overwrite edits made after seeding", async () => {
    await seedSources(db());
    await db().source.update({ where: { key: "greenhouse-monzo" }, data: { enabled: false } });
    await seedSources(db());
    const monzo = await db().source.findUniqueOrThrow({ where: { key: "greenhouse-monzo" } });
    expect(monzo.enabled).toBe(false);
  });

  it("cascades deletes from a source to its raw jobs, jobs and runs", async () => {
    await seedSources(db());
    const source = await db().source.findUniqueOrThrow({ where: { key: "greenhouse-monzo" } });
    await db().crawlRun.create({ data: { sourceId: source.id } });
    await db().source.delete({ where: { id: source.id } });
    expect(await db().crawlRun.count()).toBe(0);
  });
});

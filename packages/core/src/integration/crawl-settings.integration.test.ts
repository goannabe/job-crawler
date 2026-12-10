import { afterAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { BadRequestError, ConflictError } from "../errors";
import type { enqueueCrawl } from "../pipeline";
import type { SchedulerQueue } from "../schedule";
import { getCrawlSettings, startManualCrawl, updateCrawlSettings } from "../services";
import { createSource, db, disconnect, resetDb } from "./helpers";

function fakeQueue() {
  const upsertJobScheduler = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
  const removeJobScheduler = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => true);
  return {
    queue: { upsertJobScheduler, removeJobScheduler } as unknown as SchedulerQueue,
    upsertJobScheduler,
    removeJobScheduler,
  };
}

describe("crawl settings", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("creates the single row with today's defaults on first read", async () => {
    expect(await db().crawlSettings.count()).toBe(0);
    const settings = await getCrawlSettings();
    expect(settings).toMatchObject({
      search: { keywords: "software engineer", location: null, distanceMiles: null },
      limits: { dailyMaxPerProvider: { reed: 200, greenhouse: 500, lever: 500, jsonld: 200 } },
      schedule: { enabled: false, cron: "0 6 * * 1,4", timezone: "Europe/London" },
      providers: { reed: true, greenhouse: true, lever: true, jsonld: false },
    });
    expect(await db().crawlSettings.count()).toBe(1);
  });

  it("applies a partial patch and leaves everything else alone", async () => {
    const before = await getCrawlSettings();
    const { queue, upsertJobScheduler } = fakeQueue();
    const after = await updateCrawlSettings(
      { search: { location: "Leeds", distanceMiles: 15 }, providers: { lever: false } },
      queue,
    );
    expect(after.scheduleSync).toBe("ok");
    expect(after.search).toEqual({ ...before.search, location: "Leeds", distanceMiles: 15 });
    expect(after.providers).toEqual({ ...before.providers, lever: false });
    expect(after.limits).toEqual(before.limits);
    expect(after.schedule).toEqual(before.schedule);
    expect(upsertJobScheduler).not.toHaveBeenCalled();
    const { scheduleSync: _s, ...saved } = after;
    expect(await getCrawlSettings()).toEqual(saved);
  });

  it("syncs the BullMQ scheduler only when the schedule is part of the patch", async () => {
    const { queue, upsertJobScheduler, removeJobScheduler } = fakeQueue();
    await updateCrawlSettings({ schedule: { enabled: true, cron: "0 7 * * *" } }, queue);
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      "crawl-all",
      { pattern: "0 7 * * *", tz: "Europe/London" },
      { name: "crawl-all" },
    );
    await updateCrawlSettings({ schedule: { enabled: false } }, queue);
    expect(removeJobScheduler).toHaveBeenCalledWith("crawl-all");
    expect((await getCrawlSettings()).schedule).toMatchObject({
      enabled: false,
      cron: "0 7 * * *",
    });
  });

  it("saves the row and reports pending when the scheduler sync fails", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const failing = {
      upsertJobScheduler: async () => {
        throw new Error("redis down");
      },
      removeJobScheduler: async () => {
        throw new Error("redis down");
      },
    } as unknown as SchedulerQueue;
    const res = await updateCrawlSettings(
      { schedule: { enabled: true, cron: "0 8 * * *" }, search: { keywords: "nurse" } },
      failing,
    );
    expect(res.scheduleSync).toBe("pending");
    expect(res.schedule).toMatchObject({ enabled: true, cron: "0 8 * * *" });
    const stored = await getCrawlSettings();
    expect(stored.search.keywords).toBe("nurse");
    expect(stored.schedule.cron).toBe("0 8 * * *");
    jest.restoreAllMocks();
  });

  it("keeps a single row", async () => {
    await getCrawlSettings();
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { reed: 10 } } });
    expect(await db().crawlSettings.count()).toBe(1);
    await expect(db().crawlSettings.create({ data: { id: 2 } })).rejects.toThrow();
  });
});

describe("startManualCrawl", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  const enqueue = (calls: number[] = []) =>
    (async (sourceId: number) => {
      calls.push(sourceId);
      const run = await db().crawlRun.create({ data: { sourceId, trigger: "manual" } });
      return { runId: run.id, alreadyActive: false };
    }) as typeof enqueueCrawl;

  it("queues one run per source of every enabled provider", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    const lever = await createSource("lever-a", "lever", {});
    await updateCrawlSettings({ providers: { lever: false } });
    const calls: number[] = [];
    const { runs } = await startManualCrawl(enqueue(calls));
    expect(calls).toEqual([gh.id]);
    expect(runs).toEqual([{ runId: expect.any(Number), sourceKey: "greenhouse-a" }]);
    expect(lever.id).not.toBe(gh.id);
  });

  it("ignores the legacy sources.enabled flag", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    await db().source.update({ where: { id: gh.id }, data: { enabled: false } });
    const { runs } = await startManualCrawl(enqueue());
    expect(runs).toHaveLength(1);
  });

  it("refuses with 409 semantics while a crawl is queued or running", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    await db().crawlRun.create({ data: { sourceId: gh.id, status: "running" } });
    const calls: number[] = [];
    await expect(startManualCrawl(enqueue(calls))).rejects.toBeInstanceOf(ConflictError);
    expect(calls).toEqual([]);
  });

  it("ignores stale queued runs and finished runs", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    await db().crawlRun.create({ data: { sourceId: gh.id, status: "succeeded" } });
    await db().crawlRun.create({
      data: {
        sourceId: gh.id,
        status: "queued",
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    });
    const { runs } = await startManualCrawl(enqueue());
    expect(runs).toHaveLength(1);
  });

  it("rejects when no source belongs to an enabled provider", async () => {
    await createSource("greenhouse-a", "greenhouse", {});
    await updateCrawlSettings({ providers: { reed: false, greenhouse: false, lever: false } });
    await expect(startManualCrawl(enqueue())).rejects.toBeInstanceOf(BadRequestError);
  });

  it("leaves out a provider whose daily limit is used up and reports it", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    const lever = await createSource("lever-a", "lever", {});
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 5 } } });
    await db().crawlRun.create({
      data: { sourceId: gh.id, status: "succeeded", fetched: 5, startedAt: new Date() },
    });
    const calls: number[] = [];
    const { runs, skipped } = await startManualCrawl(enqueue(calls));
    expect(calls).toEqual([lever.id]);
    expect(runs).toHaveLength(1);
    expect(skipped).toEqual([
      { provider: "greenhouse", reason: "daily_limit_reached", resetsAt: expect.any(Date) },
    ]);
    expect(skipped[0]!.resetsAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("returns an empty skipped list when nothing is exhausted", async () => {
    await createSource("greenhouse-a", "greenhouse", {});
    expect((await startManualCrawl(enqueue())).skipped).toEqual([]);
  });

  it("refuses with daily_limit_reached when every enabled provider is exhausted", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    const lever = await createSource("lever-a", "lever", {});
    await updateCrawlSettings({
      providers: { reed: false },
      limits: { dailyMaxPerProvider: { greenhouse: 5, lever: 7 } },
    });
    await db().crawlRun.create({
      data: { sourceId: gh.id, status: "succeeded", fetched: 5, startedAt: new Date() },
    });
    await db().crawlRun.create({
      data: { sourceId: lever.id, status: "succeeded", fetched: 9, startedAt: new Date() },
    });
    const calls: number[] = [];
    const err = await startManualCrawl(enqueue(calls)).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("daily_limit_reached");
    expect(err.details).toEqual([
      expect.objectContaining({ provider: "greenhouse", limit: 5, usedToday: 5 }),
      expect.objectContaining({ provider: "lever", limit: 7, usedToday: 9 }),
    ]);
    expect(calls).toEqual([]);
  });

  it("ignores a provider that is switched off even if it has no allowance left", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    await createSource("lever-a", "lever", {});
    await updateCrawlSettings({
      providers: { greenhouse: false },
      limits: { dailyMaxPerProvider: { greenhouse: 1 } },
    });
    await db().crawlRun.create({
      data: { sourceId: gh.id, status: "succeeded", fetched: 5, startedAt: new Date() },
    });
    const { skipped, runs } = await startManualCrawl(enqueue());
    expect(skipped).toEqual([]);
    expect(runs).toHaveLength(1);
  });
});

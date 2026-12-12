import { afterAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { BadRequestError, ConflictError } from "../errors";
import type { dispatchFetch } from "../pipeline";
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
      limits: {
        dailyMaxPerProvider: { reed: 200, greenhouse: 500, lever: 500, jsonld: 200, apify: 10 },
      },
      schedule: { enabled: false, cron: "0 6 * * 1,4", timezone: "Europe/London" },
      providers: { reed: true, greenhouse: true, lever: true, jsonld: false, apify: false },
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
    }) as typeof dispatchFetch;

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

  it("lets exactly one of several simultaneous starts through", async () => {
    await createSource("greenhouse-a", "greenhouse", {});
    await createSource("lever-a", "lever", {});
    await getCrawlSettings();
    const calls: number[] = [];
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => startManualCrawl(enqueue(calls))),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(5);
    for (const r of refused) {
      expect(r.reason).toBeInstanceOf(ConflictError);
      expect(r.reason.code).toBe("crawl_in_progress");
    }
    expect(calls).toHaveLength(2);
    expect(await db().crawlRun.count()).toBe(2);
  });

  it("gives one 202 and one 409 for two concurrent starts", async () => {
    await createSource("greenhouse-a", "greenhouse", {});
    await getCrawlSettings();
    const [a, b] = await Promise.allSettled([
      startManualCrawl(enqueue()),
      startManualCrawl(enqueue()),
    ]);
    const statuses = [a, b].map((r) =>
      r.status === "fulfilled" ? 202 : r.reason instanceof ConflictError ? 409 : 500,
    );
    expect(statuses.sort()).toEqual([202, 409]);
  });

  it("fails only the runs that were never dispatched when a later dispatch throws", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", {});
    const lever = await createSource("lever-a", "lever", {});
    const dispatched: number[] = [];
    const flaky = (async (sourceId: number) => {
      if (sourceId === lever.id) throw new Error("redis down");
      dispatched.push(sourceId);
    }) as typeof dispatchFetch;
    await expect(startManualCrawl(flaky)).rejects.toMatchObject({ code: "queue_unavailable" });
    const rows = await db().crawlRun.findMany({ orderBy: { id: "asc" } });
    expect(dispatched).toEqual([gh.id]);
    expect(rows.map((r) => [r.sourceId, r.status])).toEqual([
      [gh.id, "queued"],
      [lever.id, "failed"],
    ]);
  });

  it("marks created runs failed when queueing them throws", async () => {
    await createSource("greenhouse-a", "greenhouse", {});
    const boom = (async () => {
      throw new Error("redis down");
    }) as typeof dispatchFetch;
    await expect(startManualCrawl(boom)).rejects.toMatchObject({ code: "queue_unavailable" });
    const rows = await db().crawlRun.findMany();
    expect(rows.map((r) => r.status)).toEqual(["failed"]);
    await expect(startManualCrawl(enqueue())).resolves.toBeDefined();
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

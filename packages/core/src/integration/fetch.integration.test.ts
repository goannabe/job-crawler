import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { RawRecord } from "../types";

const addToQueue = jest.fn(async () => undefined);
let batches: RawRecord[][] = [];
let failWith: Error | null = null;
let skipWith: string | null = null;
let crawlContext: { settings?: unknown } | null = null;

jest.doMock("../queue", () => ({
  QUEUES: { fetch: "crawl-fetch", process: "crawl-process", scheduler: "crawl-scheduler" },
  getQueue: () => ({ add: addToQueue }),
}));

jest.doMock("../adapters", () => {
  const actual = jest.requireActual<typeof import("../adapters")>("../adapters");
  return {
    ...actual,
    getAdapter: (type: Parameters<typeof actual.getAdapter>[0]) => ({
      ...actual.getAdapter(type),
      async *crawl(_config: unknown, ctx: { settings?: unknown; skipRun: (n: string) => void }) {
        crawlContext = ctx;
        if (skipWith) {
          ctx.skipRun(skipWith);
          return;
        }
        if (failWith) throw failWith;
        for (const b of batches) yield b;
      },
    }),
  };
});

import { updateCrawlSettings } from "../services/crawl-settings";
import { createSource, db, disconnect, ghPayload, leverPayload, resetDb, silent } from "./helpers";

let enqueueAllEnabled: typeof import("../pipeline").enqueueAllEnabled;
let enqueueCrawl: typeof import("../pipeline").enqueueCrawl;
let processRawBatch: typeof import("../pipeline").processRawBatch;
let runFetch: typeof import("../pipeline").runFetch;
let resetEnvCache: typeof import("../env").resetEnvCache;

beforeAll(async () => {
  jest.resetModules();
  ({ enqueueAllEnabled, enqueueCrawl, processRawBatch, runFetch } = await import("../pipeline"));
  ({ resetEnvCache } = await import("../env"));
});

const record = (over: Record<string, unknown> = {}) => {
  const payload = ghPayload(over);
  return { sourceJobId: String(payload.id), payload } satisfies RawRecord;
};

async function newRun(sourceId: number) {
  return db().crawlRun.create({ data: { sourceId } });
}

describe("runFetch", () => {
  beforeEach(async () => {
    await resetDb();
    batches = [];
    failWith = null;
    addToQueue.mockClear();
  });
  afterAll(disconnect);

  async function fetchOnce(sourceId: number) {
    const run = await newRun(sourceId);
    const seen: number[] = [];
    const res = await runFetch(
      sourceId,
      run.id,
      async (ids) => {
        seen.push(...ids);
        await processRawBatch(run.id, ids, silent);
      },
      silent,
    );
    return { run, res, seen };
  }

  it("stores new raw rows, processes them and marks the run succeeded", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record({ id: 1 }), record({ id: 2, title: "Platform Engineer" })]];

    const { run, res, seen } = await fetchOnce(source.id);
    expect(res).toEqual({ fetched: 2, newOrChanged: 2 });
    expect(seen).toHaveLength(2);
    expect(await db().rawJob.count()).toBe(2);
    expect(await db().job.count()).toBe(2);

    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done.status).toBe("succeeded");
    expect(done.fetched).toBe(2);
    expect(done.newOrChanged).toBe(2);
    expect(done.processed).toBe(2);
    expect(done.startedAt).not.toBeNull();
    expect(done.finishedAt).not.toBeNull();
    const refreshed = await db().source.findUniqueOrThrow({ where: { id: source.id } });
    expect(refreshed.lastCrawledAt).not.toBeNull();
  });

  it("hands the current crawl settings to the adapter", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await updateCrawlSettings({ search: { keywords: "nurse", location: "Leeds" } });
    await fetchOnce(source.id);
    expect(crawlContext?.settings).toMatchObject({
      search: { keywords: "nurse", location: "Leeds" },
      limits: { dailyMaxPerProvider: { reed: 200, greenhouse: 500, lever: 500, jsonld: 200 } },
    });
  });

  it("hands the adapter a budget equal to today's allowance", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 40 } } });
    await fetchOnce(source.id);
    expect((crawlContext as { budget?: number } | null)?.budget).toBe(40);
  });

  it("stops at the budget, flags the run and keeps only what fits", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 3 } } });
    batches = [
      [record({ id: 1 }), record({ id: 2 })],
      [record({ id: 3 }), record({ id: 4 })],
      [record({ id: 5 })],
    ];
    const { run, res } = await fetchOnce(source.id);
    expect(res.fetched).toBe(3);
    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done).toMatchObject({ status: "succeeded", fetched: 3, limitReached: true });
    expect(await db().rawJob.count()).toBe(3);
  });

  it("does not flag the run when the source fits within the budget", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    batches = [[record({ id: 1 })]];
    const { run } = await fetchOnce(source.id);
    expect((await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } })).limitReached).toBe(
      false,
    );
  });

  it("gives a second run the same day only the remainder, shared across boards", async () => {
    const a = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    const b = await createSource("greenhouse-b", "greenhouse", { boardToken: "b" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 5 } } });
    batches = [[record({ id: 1 }), record({ id: 2 }), record({ id: 3 })]];
    await fetchOnce(a.id);
    batches = [[record({ id: 11 }), record({ id: 12 }), record({ id: 13 })]];
    const second = await fetchOnce(b.id);
    expect(second.res.fetched).toBe(2);
    const run = await db().crawlRun.findUniqueOrThrow({ where: { id: second.run.id } });
    expect(run).toMatchObject({ fetched: 2, limitReached: true });
  });

  it("finishes immediately without calling the adapter when the allowance is used up", async () => {
    const a = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    const b = await createSource("greenhouse-b", "greenhouse", { boardToken: "b" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 1 } } });
    batches = [[record({ id: 1 })]];
    await fetchOnce(a.id);
    crawlContext = null;
    batches = [[record({ id: 2 })]];
    const second = await fetchOnce(b.id);
    expect(crawlContext).toBeNull();
    expect(second.res).toEqual({ fetched: 0, newOrChanged: 0 });
    const run = await db().crawlRun.findUniqueOrThrow({ where: { id: second.run.id } });
    expect(run).toMatchObject({ status: "succeeded", fetched: 0, limitReached: true });
    expect(run.finishedAt).not.toBeNull();
    const src = await db().source.findUniqueOrThrow({ where: { id: b.id } });
    expect(src.lastCrawledAt).toBeNull();
  });

  it("crawls every board when four run two at a time within the limit", async () => {
    const sources = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        createSource(`greenhouse-${n}`, "greenhouse", { boardToken: `b${n}` }),
      ),
    );
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 100 } } });
    batches = [
      [1, 2, 3, 4, 5].map((id) => record({ id })),
      [6, 7, 8, 9, 10].map((id) => record({ id })),
    ];
    const done = [
      ...(await Promise.all([fetchOnce(sources[0]!.id), fetchOnce(sources[1]!.id)])),
      ...(await Promise.all([fetchOnce(sources[2]!.id), fetchOnce(sources[3]!.id)])),
    ];
    const runs = await db().crawlRun.findMany({ orderBy: { id: "asc" } });
    expect(runs).toHaveLength(4);
    expect(runs.every((r) => r.fetched === 10 && !r.limitReached && r.status === "succeeded")).toBe(
      true,
    );
    expect(done.reduce((n, d) => n + d.res.fetched, 0)).toBe(40);
  });

  it("stops at exactly the limit when the boards together want more, flagging the later ones", async () => {
    const sources = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        createSource(`greenhouse-${n}`, "greenhouse", { boardToken: `b${n}` }),
      ),
    );
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 25 } } });
    batches = [
      [1, 2, 3, 4, 5].map((id) => record({ id })),
      [6, 7, 8, 9, 10].map((id) => record({ id })),
    ];
    await Promise.all([fetchOnce(sources[0]!.id), fetchOnce(sources[1]!.id)]);
    await Promise.all([fetchOnce(sources[2]!.id), fetchOnce(sources[3]!.id)]);
    const runs = await db().crawlRun.findMany({ orderBy: { id: "asc" } });
    expect(runs.reduce((n, r) => n + r.fetched, 0)).toBe(25);
    expect(runs.slice(0, 2).every((r) => !r.limitReached)).toBe(true);
    expect(runs.slice(2).every((r) => r.limitReached)).toBe(true);
    expect(await db().rawJob.count()).toBe(25);
  });

  it("does not count or store postings that fail the UK policy", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 3 } } });
    const us = [1, 2, 3, 4].map((id) => record({ id, location: { name: "New York, NY, USA" } }));
    const uk = [11, 12].map((id) => record({ id }));
    batches = [[...us, ...uk]];
    const { run, res } = await fetchOnce(source.id);
    expect(res.fetched).toBe(2);
    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done).toMatchObject({ fetched: 2, limitReached: false });
    expect(await db().rawJob.count()).toBe(2);
  });

  it("counts a job once per run even when it appears in several batches", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    batches = [
      [record({ id: 1 }), record({ id: 2 }), record({ id: 2 })],
      [record({ id: 2 }), record({ id: 3 })],
    ];
    const { run, res } = await fetchOnce(source.id);
    expect(res.fetched).toBe(3);
    expect((await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } })).fetched).toBe(3);
    expect(await db().rawJob.count()).toBe(3);
  });

  it("does not count another provider's fetches against the limit", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    const lv = await createSource("lever-a", "lever", { site: "a" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 2, lever: 2 } } });
    batches = [[record({ id: 1 }), record({ id: 2 })]];
    await fetchOnce(gh.id);
    const lp = leverPayload();
    batches = [[{ sourceJobId: String(lp.id), payload: lp }]];
    const res = await fetchOnce(lv.id);
    expect(res.res.fetched).toBe(1);
  });

  it("detects unchanged payloads: no new raw row, only last_seen_at moves", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record({ id: 1 })]];
    await fetchOnce(source.id);

    const longAgo = new Date("2026-01-01T00:00:00Z");
    await db().job.updateMany({ data: { lastSeenAt: longAgo } });
    const before = await db().job.findFirstOrThrow();

    const second = await fetchOnce(source.id);
    expect(second.res).toEqual({ fetched: 1, newOrChanged: 0 });
    expect(second.seen).toEqual([]);
    expect(await db().rawJob.count()).toBe(1);

    const after = await db().job.findFirstOrThrow();
    expect(after.lastSeenAt.getTime()).toBeGreaterThan(longAgo.getTime());
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after.title).toBe(before.title);
  });

  it("stores a new raw row when the payload changes and updates the job", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record({ id: 1 })]];
    await fetchOnce(source.id);

    batches = [[record({ id: 1, title: "Principal Engineer" })]];
    const second = await fetchOnce(source.id);
    expect(second.res).toEqual({ fetched: 1, newOrChanged: 1 });
    expect(await db().rawJob.count()).toBe(2);
    expect(await db().job.count()).toBe(1);
    expect((await db().job.findFirstOrThrow()).title).toBe("Principal Engineer");
  });

  it("collapses duplicate ids inside one batch", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record({ id: 1 }), record({ id: 1 })]];
    const { res } = await fetchOnce(source.id);
    expect(res).toEqual({ fetched: 1, newOrChanged: 1 });
  });

  it("marks the run failed and keeps the error when the adapter throws", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    failWith = new Error("upstream exploded");
    const run = await newRun(source.id);
    await expect(runFetch(source.id, run.id, async () => {}, silent)).rejects.toThrow(
      "upstream exploded",
    );
    const failed = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("upstream exploded");
    expect(failed.finishedAt).not.toBeNull();
  });

  it("expires a run queued long before the worker started, without crawling", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record()]];
    const run = await db().crawlRun.create({
      data: { sourceId: source.id, createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    });
    const res = await runFetch(source.id, run.id, async () => undefined, silent, {
      expireQueuedBefore: new Date(Date.now() - 2 * 60 * 60 * 1000),
    });
    expect(res).toEqual({ fetched: 0, newOrChanged: 0 });
    const after = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("failed");
    expect(after.error).toMatch(/^expired/);
    expect(await db().rawJob.count()).toBe(0);
  });

  it("still crawls an old run that was queued after the worker started", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", {
      boardToken: "acme",
      companyName: "Acme",
    });
    batches = [[record()]];
    const run = await db().crawlRun.create({
      data: { sourceId: source.id, createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    });
    const res = await runFetch(source.id, run.id, async () => undefined, silent, {
      expireQueuedBefore: new Date(Date.now() - 5 * 60 * 60 * 1000),
    });
    expect(res).toEqual({ fetched: 1, newOrChanged: 1 });
    expect((await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe(
      "succeeded",
    );
  });

  it("rejects an unknown source id", async () => {
    await expect(runFetch(9999, 1, async () => {}, silent)).rejects.toThrow("Source 9999");
  });
});

describe("enqueueCrawl", () => {
  beforeEach(async () => {
    await resetDb();
    addToQueue.mockClear();
  });
  afterAll(disconnect);

  it("creates a queued run and adds a fetch job", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    const res = await enqueueCrawl(source.id, "test");
    expect(res.alreadyActive).toBe(false);
    const run = await db().crawlRun.findUniqueOrThrow({ where: { id: res.runId } });
    expect(run.status).toBe("queued");
    expect(run.trigger).toBe("test");
    expect(addToQueue).toHaveBeenCalledTimes(1);
  });

  it("does not queue a second run while one is in flight", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    const first = await enqueueCrawl(source.id);
    const second = await enqueueCrawl(source.id);
    expect(second).toEqual({ runId: first.runId, alreadyActive: true });
    expect(await db().crawlRun.count()).toBe(1);
    expect(addToQueue).toHaveBeenCalledTimes(1);
  });

  it("marks the run failed and rethrows when dispatching throws", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    const boom = async () => {
      throw new Error("redis down");
    };
    await expect(enqueueCrawl(source.id, "test", boom)).rejects.toThrow("redis down");
    const run = await db().crawlRun.findFirstOrThrow();
    expect(run).toMatchObject({ status: "failed", error: "could not be queued" });
    const again = await enqueueCrawl(source.id, "test");
    expect(again.alreadyActive).toBe(false);
  });

  it("creates one run for simultaneous calls on the same source", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await updateCrawlSettings({ providers: { lever: false } });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => enqueueCrawl(source.id, "test")),
    );
    expect(results.filter((r) => !r.alreadyActive)).toHaveLength(1);
    expect(new Set(results.map((r) => r.runId)).size).toBe(1);
    expect(await db().crawlRun.count()).toBe(1);
    expect(addToQueue).toHaveBeenCalledTimes(1);
  });

  it("ignores stale in-flight runs older than two hours", async () => {
    const source = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    await db().crawlRun.create({
      data: {
        sourceId: source.id,
        status: "running",
        createdAt: new Date(Date.now() - 3 * 3600_000),
      },
    });
    const res = await enqueueCrawl(source.id);
    expect(res.alreadyActive).toBe(false);
  });
});

describe("enqueueAllEnabled", () => {
  beforeEach(async () => {
    await resetDb();
    addToQueue.mockClear();
  });
  afterAll(disconnect);

  it("queues sources of enabled providers and skips recently crawled ones when asked", async () => {
    const a = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    const b = await createSource("greenhouse-b", "greenhouse", { boardToken: "b" });
    await createSource("lever-c", "lever", { site: "c" });
    await updateCrawlSettings({ providers: { lever: false } });
    await db().source.update({ where: { id: b.id }, data: { lastCrawledAt: new Date() } });

    const fresh = await enqueueAllEnabled("test", 60);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.alreadyActive).toBe(false);
    const run = await db().crawlRun.findFirstOrThrow();
    expect(run.sourceId).toBe(a.id);

    const all = await enqueueAllEnabled("test", 0);
    expect(all).toHaveLength(2);
  });

  it("does not enqueue a provider whose daily limit is used up, and logs it", async () => {
    const gh = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    await createSource("lever-a", "lever", { site: "a" });
    await updateCrawlSettings({ limits: { dailyMaxPerProvider: { greenhouse: 3 } } });
    await db().crawlRun.create({
      data: { sourceId: gh.id, status: "succeeded", fetched: 3, startedAt: new Date() },
    });
    const lines: string[] = [];
    const queued = await enqueueAllEnabled("schedule", 0, (m) => lines.push(m));
    expect(queued).toHaveLength(1);
    const run = await db().crawlRun.findFirstOrThrow({ where: { status: "queued" } });
    const lever = await db().source.findUniqueOrThrow({ where: { key: "lever-a" } });
    expect(run.sourceId).toBe(lever.id);
    expect(lines.join("\n")).toContain("greenhouse: daily limit of 3 reached");
  });
});

describe("runFetch skipping", () => {
  const saved = {
    token: process.env.APIFY_TOKEN,
    actor: process.env.APIFY_ACTOR_ID,
    profile: process.env.APIFY_PROFILE,
  };
  beforeEach(async () => {
    await resetDb();
    batches = [];
    failWith = null;
    skipWith = null;
    delete process.env.APIFY_PROFILE;
    resetEnvCache();
  });
  afterAll(async () => {
    for (const [k, v] of [
      ["APIFY_TOKEN", saved.token],
      ["APIFY_ACTOR_ID", saved.actor],
      ["APIFY_PROFILE", saved.profile],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetEnvCache();
    await disconnect();
  });

  it("records a note and succeeds when the Apify connector is not configured", async () => {
    delete process.env.APIFY_TOKEN;
    delete process.env.APIFY_ACTOR_ID;
    delete process.env.APIFY_PROFILE;
    resetEnvCache();
    const source = await createSource("apify", "apify", {});
    const run = await db().crawlRun.create({ data: { sourceId: source.id } });
    const res = await runFetch(source.id, run.id, async () => undefined, silent);
    expect(res).toEqual({ fetched: 0, newOrChanged: 0 });
    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done.status).toBe("succeeded");
    expect(done.note).toContain("not configured");
    expect(done.error).toBeNull();
    expect(done.fetched).toBe(0);
    expect(
      (await db().source.findUniqueOrThrow({ where: { id: source.id } })).lastCrawledAt,
    ).toBeNull();
  });

  it("skips an unknown profile", async () => {
    process.env.APIFY_TOKEN = "tok_test";
    process.env.APIFY_ACTOR_ID = "someone~job-listings";
    process.env.APIFY_PROFILE = "nope";
    resetEnvCache();
    const source = await createSource("apify", "apify", {});
    const run = await db().crawlRun.create({ data: { sourceId: source.id } });
    await runFetch(source.id, run.id, async () => undefined, silent);
    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done.status).toBe("succeeded");
    expect(done.note).toContain("unknown APIFY_PROFILE");
  });

  it("records the adapter's skip note and leaves lastCrawledAt alone", async () => {
    process.env.APIFY_TOKEN = "tok_test";
    process.env.APIFY_ACTOR_ID = "someone~job-listings";
    resetEnvCache();
    skipWith = "Apify monthly credit guard: over budget";
    const source = await createSource("apify", "apify", {});
    const run = await db().crawlRun.create({ data: { sourceId: source.id } });
    const res = await runFetch(source.id, run.id, async () => undefined, silent);
    expect(res).toEqual({ fetched: 0, newOrChanged: 0 });
    const done = await db().crawlRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(done).toMatchObject({ status: "succeeded", note: skipWith, fetched: 0 });
    expect(
      (await db().source.findUniqueOrThrow({ where: { id: source.id } })).lastCrawledAt,
    ).toBeNull();
  });

  it("hands the adapter the source's last crawl time", async () => {
    process.env.APIFY_TOKEN = "tok_test";
    process.env.APIFY_ACTOR_ID = "someone~job-listings";
    resetEnvCache();
    const last = new Date("2026-12-09T06:00:00Z");
    const source = await createSource("apify", "apify", {});
    await db().source.update({ where: { id: source.id }, data: { lastCrawledAt: last } });
    const run = await db().crawlRun.create({ data: { sourceId: source.id } });
    await runFetch(source.id, run.id, async () => undefined, silent);
    expect((crawlContext as unknown as { lastCrawledAt: Date }).lastCrawledAt).toEqual(last);
  });
});

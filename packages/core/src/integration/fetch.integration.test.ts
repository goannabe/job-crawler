import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { RawRecord } from "../types";

const addToQueue = jest.fn(async () => undefined);
let batches: RawRecord[][] = [];
let failWith: Error | null = null;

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
      async *crawl() {
        if (failWith) throw failWith;
        for (const b of batches) yield b;
      },
    }),
  };
});

import { createSource, db, disconnect, ghPayload, resetDb, silent } from "./helpers";

let enqueueAllEnabled: typeof import("../pipeline").enqueueAllEnabled;
let enqueueCrawl: typeof import("../pipeline").enqueueCrawl;
let processRawBatch: typeof import("../pipeline").processRawBatch;
let runFetch: typeof import("../pipeline").runFetch;

beforeAll(async () => {
  jest.resetModules();
  ({ enqueueAllEnabled, enqueueCrawl, processRawBatch, runFetch } = await import("../pipeline"));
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

  it("queues enabled sources and skips recently crawled ones when asked", async () => {
    const a = await createSource("greenhouse-a", "greenhouse", { boardToken: "a" });
    const b = await createSource("greenhouse-b", "greenhouse", { boardToken: "b" });
    const c = await createSource("greenhouse-c", "greenhouse", { boardToken: "c" });
    await db().source.update({ where: { id: c.id }, data: { enabled: false } });
    await db().source.update({ where: { id: b.id }, data: { lastCrawledAt: new Date() } });

    const fresh = await enqueueAllEnabled("test", 60);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.alreadyActive).toBe(false);
    const run = await db().crawlRun.findFirstOrThrow();
    expect(run.sourceId).toBe(a.id);

    const all = await enqueueAllEnabled("test", 0);
    expect(all).toHaveLength(2);
  });
});

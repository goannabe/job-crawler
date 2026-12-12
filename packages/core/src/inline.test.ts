import { describe, expect, it, jest } from "@jest/globals";
import {
  cancelInFlightRuns,
  crawlAllInline,
  crawlSourceInline,
  inFlightRunIds,
  inlineTrigger,
  installCancelHandlers,
  type InlineDeps,
} from "./inline";

const sources = [
  { id: 1, key: "gh-a" },
  { id: 2, key: "lever-b" },
  { id: 3, key: "reed-c" },
];

function harness(opts: { failing?: string[]; active?: string[]; list?: typeof sources } = {}) {
  const started: { sourceId: number; trigger: string }[] = [];
  const fetched: number[] = [];
  const logs: string[] = [];
  const keyOf = (id: number) => sources.find((s) => s.id === id)!.key;
  const deps: Partial<InlineDeps> = {
    listEnabledSources: async () => opts.list ?? sources,
    expireStale: async () => {
      logs.push("expired-stale");
      return 0;
    },
    startRun: async (sourceId, trigger) => {
      started.push({ sourceId, trigger });
      return {
        runId: 100 + sourceId,
        alreadyActive: opts.active?.includes(keyOf(sourceId)) ?? false,
      };
    },
    fetchSource: (async (
      sourceId: number,
      _runId: number,
      onNewRaw: (ids: number[]) => Promise<void>,
    ) => {
      fetched.push(sourceId);
      if (opts.failing?.includes(keyOf(sourceId))) throw new Error(`boom ${keyOf(sourceId)}`);
      await onNewRaw([sourceId * 10]);
      return { fetched: 1, newOrChanged: 1 };
    }) as InlineDeps["fetchSource"],
    processBatch: (async () => ({
      processed: 2,
      skipped: 1,
      rejected: [],
    })) as InlineDeps["processBatch"],
    log: (m) => logs.push(m),
  };
  return { deps, started, fetched, logs };
}

describe("crawlAllInline", () => {
  it("crawls every enabled source one after another with the given trigger", async () => {
    const h = harness();
    const summary = await crawlAllInline("github-actions", h.deps);
    expect(h.fetched).toEqual([1, 2, 3]);
    expect(h.started).toEqual([
      { sourceId: 1, trigger: "github-actions" },
      { sourceId: 2, trigger: "github-actions" },
      { sourceId: 3, trigger: "github-actions" },
    ]);
    expect(summary.failed).toBe(0);
    expect(summary.results.map((r) => [r.sourceKey, r.outcome, r.processed, r.skipped])).toEqual([
      ["gh-a", "succeeded", 2, 1],
      ["lever-b", "succeeded", 2, 1],
      ["reed-c", "succeeded", 2, 1],
    ]);
  });

  it("keeps going after a source fails and reports the failure", async () => {
    const h = harness({ failing: ["lever-b"] });
    const summary = await crawlAllInline("cli-inline", h.deps);
    expect(h.fetched).toEqual([1, 2, 3]);
    expect(summary.failed).toBe(1);
    expect(summary.results[1]).toMatchObject({
      sourceKey: "lever-b",
      outcome: "failed",
      runId: 102,
      error: "boom lever-b",
    });
    expect(summary.results[2]!.outcome).toBe("succeeded");
    expect(h.logs.some((l) => l.includes("lever-b: failed: boom lever-b"))).toBe(true);
  });

  it("counts a failure to start a run as a failed source and continues", async () => {
    const h = harness();
    const startRun = jest.fn<InlineDeps["startRun"]>(async (id) => {
      if (id === 1) throw new Error("db down");
      return { runId: id, alreadyActive: false };
    });
    const summary = await crawlAllInline("cli-inline", { ...h.deps, startRun });
    expect(summary.failed).toBe(1);
    expect(summary.results[0]).toMatchObject({ outcome: "failed", runId: null, error: "db down" });
    expect(h.fetched).toEqual([2, 3]);
  });

  it("does not start a source that already has an active run and does not count it as failed", async () => {
    const h = harness({ active: ["gh-a"] });
    const summary = await crawlAllInline("cli-inline", h.deps);
    expect(h.fetched).toEqual([2, 3]);
    expect(summary.failed).toBe(0);
    expect(summary.results[0]).toMatchObject({ outcome: "already_active", runId: 101 });
  });

  it("does nothing when no provider has sources to crawl", async () => {
    const h = harness({ list: [] });
    expect(await crawlAllInline("cli-inline", h.deps)).toEqual({ results: [], failed: 0 });
    expect(h.started).toEqual([]);
  });
});

describe("crawlSourceInline", () => {
  it("returns a failed result instead of throwing", async () => {
    const h = harness({ failing: ["gh-a"] });
    const r = await crawlSourceInline(sources[0]!, "cli-inline", h.deps);
    expect(r.outcome).toBe("failed");
  });
});

describe("inlineTrigger", () => {
  it("records github-actions only when running on GitHub Actions", () => {
    expect(inlineTrigger({ GITHUB_ACTIONS: "true" })).toBe("github-actions");
    expect(inlineTrigger({ GITHUB_ACTIONS: "false" })).toBe("cli-inline");
    expect(inlineTrigger({})).toBe("cli-inline");
  });
});

describe("stale runs", () => {
  it("expires stale runs once before crawling all sources", async () => {
    const h = harness();
    await crawlAllInline("cli-inline", h.deps);
    expect(h.logs.filter((l) => l === "expired-stale")).toHaveLength(1);
    expect(h.logs.indexOf("expired-stale")).toBe(0);
  });

  it("expires stale runs before starting a single source", async () => {
    const h = harness();
    const order: string[] = [];
    await crawlSourceInline(sources[0]!, "cli-inline", {
      ...h.deps,
      expireStale: async () => {
        order.push("expire");
        return 1;
      },
      startRun: async (id) => {
        order.push("start");
        return { runId: id, alreadyActive: false };
      },
    });
    expect(order).toEqual(["expire", "start"]);
  });
});

describe("cancellation", () => {
  it("knows which run is in flight and marks it cancelled", async () => {
    const h = harness();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const pending = crawlSourceInline(sources[0]!, "cli-inline", {
      ...h.deps,
      fetchSource: (async () => {
        await gate;
        return { fetched: 0, newOrChanged: 0 };
      }) as InlineDeps["fetchSource"],
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(inFlightRunIds()).toEqual([101]);
    const marked: number[][] = [];
    expect(await cancelInFlightRuns(async (ids) => marked.push(ids))).toEqual([101]);
    expect(marked).toEqual([[101]]);
    release();
    await pending;
    expect(inFlightRunIds()).toEqual([]);
    expect(await cancelInFlightRuns(async (ids) => marked.push(ids))).toEqual([]);
    expect(marked).toHaveLength(1);
  });

  it("registers SIGINT and SIGTERM handlers that cancel once, exit non-zero, and exit at once on a second signal", async () => {
    const handlers = new Map<string, () => void>();
    const exits: number[] = [];
    const cancel = jest.fn(async () => [5, 6]);
    const logs: string[] = [];
    installCancelHandlers({
      on: (s, h) => handlers.set(s, h),
      exit: (c) => exits.push(c),
      cancel,
      log: (m) => logs.push(m),
    });
    expect([...handlers.keys()].sort()).toEqual(["SIGINT", "SIGTERM"]);
    handlers.get("SIGTERM")!();
    expect(exits).toEqual([]);
    handlers.get("SIGINT")!();
    expect(exits).toEqual([1]);
    await new Promise((r) => setTimeout(r, 10));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(exits).toEqual([1, 1]);
    expect(logs[0]).toContain("2 run(s)");
  });

  it("still exits non-zero when marking the runs fails", async () => {
    const handlers = new Map<string, () => void>();
    const exits: number[] = [];
    installCancelHandlers({
      on: (s, h) => handlers.set(s, h),
      exit: (c) => exits.push(c),
      cancel: async () => {
        throw new Error("db gone");
      },
    });
    handlers.get("SIGINT")!();
    await new Promise((r) => setTimeout(r, 10));
    expect(exits).toEqual([1]);
  });
});

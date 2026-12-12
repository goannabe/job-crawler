import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import {
  cancelInFlightRuns,
  crawlAllInline,
  crawlSourceInline,
  listEnabledSources,
} from "../inline";
import { createRunIfIdle, runFetch } from "../pipeline";
import { updateCrawlSettings } from "../services/crawl-settings";
import { createSource, db, disconnect, resetDb, silent } from "./helpers";

describe("inline crawl of all enabled sources", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  const fetchOrFail =
    (failFor: number[]): typeof runFetch =>
    async (sourceId, runId) => {
      if (failFor.includes(sourceId)) {
        await db().crawlRun.update({
          where: { id: runId },
          data: { status: "failed", finishedAt: new Date(), error: "boom" },
        });
        throw new Error("boom");
      }
      await db().crawlRun.update({
        where: { id: runId },
        data: { status: "succeeded", finishedAt: new Date() },
      });
      return { fetched: 0, newOrChanged: 0 };
    };

  it("records github-actions runs, keeps going after a failure and reports it", async () => {
    const a = await createSource("a-greenhouse", "greenhouse", {});
    const b = await createSource("b-lever", "lever", {});
    const c = await createSource("c-greenhouse", "greenhouse", {});
    const summary = await crawlAllInline("github-actions", {
      fetchSource: fetchOrFail([b.id]),
      log: silent,
    });
    expect(summary.failed).toBe(1);
    expect(summary.results.map((r) => [r.sourceKey, r.outcome])).toEqual([
      ["a-greenhouse", "succeeded"],
      ["b-lever", "failed"],
      ["c-greenhouse", "succeeded"],
    ]);
    const rows = await db().crawlRun.findMany({ orderBy: { id: "asc" } });
    expect(rows.map((r) => [r.sourceId, r.trigger, r.status])).toEqual([
      [a.id, "github-actions", "succeeded"],
      [b.id, "github-actions", "failed"],
      [c.id, "github-actions", "succeeded"],
    ]);
  });

  it("skips providers that are switched off or at their daily limit", async () => {
    await createSource("gh", "greenhouse", {});
    await createSource("lv", "lever", {});
    await createSource("rd", "reed", {});
    await updateCrawlSettings({ providers: { reed: false } });
    const lever = await db().source.findUniqueOrThrow({ where: { key: "lv" } });
    await db().crawlRun.create({
      data: { sourceId: lever.id, status: "succeeded", fetched: 500, startedAt: new Date() },
    });
    const logs: string[] = [];
    const listed = await listEnabledSources((m) => logs.push(m));
    expect(listed.map((s) => s.key)).toEqual(["gh"]);
    expect(logs.join("\n")).toContain("lever: daily limit of 500 reached");
  });

  it("does not start a source that already has an active run", async () => {
    const a = await createSource("a-greenhouse", "greenhouse", {});
    const active = await createRunIfIdle(a.id, "manual");
    const r = await crawlSourceInline({ id: a.id, key: a.key }, "cli-inline", {
      fetchSource: fetchOrFail([]),
      log: silent,
    });
    expect(r).toMatchObject({ outcome: "already_active", runId: active.runId });
    expect(await db().crawlRun.count()).toBe(1);
  });

  it("marks runs stuck beyond the stale window as failed so the source can run again", async () => {
    const a = await createSource("a-greenhouse", "greenhouse", {});
    const stuck = await db().crawlRun.create({
      data: {
        sourceId: a.id,
        status: "running",
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    });
    const fresh = await db().crawlRun.create({ data: { sourceId: a.id, status: "queued" } });
    const summary = await crawlAllInline("github-actions", {
      fetchSource: fetchOrFail([]),
      log: silent,
    });
    expect(summary.results[0]!.outcome).toBe("already_active");
    expect(summary.results[0]!.runId).toBe(fresh.id);
    const after = await db().crawlRun.findUniqueOrThrow({ where: { id: stuck.id } });
    expect(after.status).toBe("failed");
    expect(after.error).toContain("expired");
  });

  it("runs a source whose only earlier run was stale", async () => {
    const a = await createSource("a-greenhouse", "greenhouse", {});
    await db().crawlRun.create({
      data: {
        sourceId: a.id,
        status: "queued",
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    });
    const r = await crawlSourceInline({ id: a.id, key: a.key }, "github-actions", {
      fetchSource: fetchOrFail([]),
      log: silent,
    });
    expect(r.outcome).toBe("succeeded");
  });

  it("marks the in-flight run failed with error cancelled", async () => {
    const a = await createSource("a-greenhouse", "greenhouse", {});
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    const pending = crawlSourceInline({ id: a.id, key: a.key }, "github-actions", {
      fetchSource: (async (_id: number, runId: number) => {
        await db().crawlRun.update({ where: { id: runId }, data: { status: "running" } });
        await gate;
        return { fetched: 0, newOrChanged: 0 };
      }) as typeof runFetch,
      log: silent,
    });
    await new Promise((res) => setTimeout(res, 300));
    const ids = await cancelInFlightRuns();
    expect(ids).toHaveLength(1);
    const row = await db().crawlRun.findUniqueOrThrow({ where: { id: ids[0]! } });
    expect(row).toMatchObject({ status: "failed", error: "cancelled" });
    expect(row.finishedAt).not.toBeNull();
    release();
    await pending;
  });
});

import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { requestGithubCrawl } from "../services";
import { createSource, db, disconnect, resetDb } from "./helpers";

const env = {
  GITHUB_DISPATCH_TOKEN: "tok",
  GITHUB_REPOSITORY: "owner/repo",
  GITHUB_CRAWL_WORKFLOW: "crawl.yml",
  GITHUB_CRAWL_REF: "main",
};

function recorder() {
  const bodies: unknown[] = [];
  const fetch = async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { status: 204 };
  };
  return { bodies, fetch };
}

describe("requestGithubCrawl against the database", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("dispatches when nothing is running and creates no run rows itself", async () => {
    await createSource("gh", "greenhouse", {});
    const r = recorder();
    const res = await requestGithubCrawl({}, { env, fetch: r.fetch });
    expect(res.message).toMatch(/within about a minute/);
    expect(r.bodies).toEqual([{ ref: "main", inputs: {} }]);
    expect(await db().crawlRun.count()).toBe(0);
  });

  it("refuses with 409 while any crawl is queued or running", async () => {
    const s = await createSource("gh", "greenhouse", {});
    await db().crawlRun.create({ data: { sourceId: s.id, status: "running" } });
    const r = recorder();
    await expect(requestGithubCrawl({}, { env, fetch: r.fetch })).rejects.toMatchObject({
      code: "crawl_in_progress",
    });
    expect(r.bodies).toEqual([]);
  });

  it("ignores a run that is stuck beyond the stale window", async () => {
    const s = await createSource("gh", "greenhouse", {});
    await db().crawlRun.create({
      data: {
        sourceId: s.id,
        status: "running",
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    });
    const r = recorder();
    await requestGithubCrawl({}, { env, fetch: r.fetch });
    expect(r.bodies).toHaveLength(1);
  });

  it("only looks at the requested source when one is given", async () => {
    const a = await createSource("gh-a", "greenhouse", {});
    await createSource("gh-b", "greenhouse", {});
    await db().crawlRun.create({ data: { sourceId: a.id, status: "queued" } });
    const r = recorder();
    await requestGithubCrawl({ source: "gh-b" }, { env, fetch: r.fetch });
    expect(r.bodies).toEqual([{ ref: "main", inputs: { source: "gh-b" } }]);
    await expect(
      requestGithubCrawl({ source: "gh-a" }, { env, fetch: r.fetch }),
    ).rejects.toMatchObject({ code: "crawl_in_progress" });
  });

  it("reports every provider used up as 409 daily_limit_reached before dispatching", async () => {
    const s = await createSource("lv", "lever", {});
    await db().crawlSettings.upsert({
      where: { id: 1 },
      create: { id: 1, providerReed: false, providerGreenhouse: false, providerJsonld: false },
      update: { providerReed: false, providerGreenhouse: false, providerJsonld: false },
    });
    await db().crawlRun.create({
      data: { sourceId: s.id, status: "succeeded", fetched: 500, startedAt: new Date() },
    });
    const r = recorder();
    await expect(requestGithubCrawl({}, { env, fetch: r.fetch })).rejects.toMatchObject({
      code: "daily_limit_reached",
    });
    expect(r.bodies).toEqual([]);
  });
});

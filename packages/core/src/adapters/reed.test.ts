import { describe, expect, it } from "@jest/globals";
import type { CrawlSettings } from "../services/crawl-settings";
import { buildReedPageParams, buildReedSearchPlan, isWithinDays, reedAdapter } from "./reed";

const settings = (over: Partial<CrawlSettings["search"]> = {}): CrawlSettings => ({
  search: {
    keywords: "software engineer",
    location: null,
    distanceMiles: null,
    postedWithinDays: null,
    ...over,
  },
  limits: {
    dailyMaxPerProvider: { reed: 1000, greenhouse: 500, lever: 500, jsonld: 200, apify: 10 },
  },
  schedule: { enabled: false, cron: "0 6 * * 1,4", timezone: "Europe/London" },
  providers: { reed: true, greenhouse: true, lever: true, jsonld: false, apify: false },
  updatedAt: new Date("2026-12-10T00:00:00Z"),
});

const config = reedAdapter.configSchema.parse({});

describe("buildReedSearchPlan", () => {
  it("maps the shared filter to Reed parameters", () => {
    const plan = buildReedSearchPlan(
      config,
      settings({
        keywords: "data engineer",
        location: "London",
        distanceMiles: 20,
        postedWithinDays: 7,
      }),
      500,
    );
    expect(plan).toEqual({
      keywords: "data engineer",
      locationName: "London",
      distanceFromLocation: 20,
      maxResults: 500,
      postedWithinDays: 7,
    });
  });

  it("drops the distance when there is no location", () => {
    const plan = buildReedSearchPlan(config, settings({ distanceMiles: 20 }), 500);
    expect(plan.locationName).toBeUndefined();
    expect(plan.distanceFromLocation).toBeUndefined();
  });

  it("lets the budget decide when the source config has no ceiling", () => {
    expect(config.maxResults).toBeUndefined();
    expect(buildReedSearchPlan(config, settings({}), 321).maxResults).toBe(321);
  });

  it("caps results at the smaller of the source config and the budget", () => {
    expect(buildReedSearchPlan(config, settings({}), 100).maxResults).toBe(100);
    expect(buildReedSearchPlan({ ...config, maxResults: 50 }, settings({}), 100).maxResults).toBe(
      50,
    );
  });
});

describe("buildReedPageParams", () => {
  it("builds the query string for the first page", () => {
    const plan = buildReedSearchPlan(
      config,
      settings({ keywords: "nurse", location: "Leeds", distanceMiles: 10 }),
      250,
    );
    const params = buildReedPageParams(plan, 0);
    expect(Object.fromEntries(params)).toEqual({
      resultsToTake: "100",
      resultsToSkip: "0",
      keywords: "nurse",
      locationName: "Leeds",
      distanceFromLocation: "10",
    });
  });

  it("never asks for more than the cap on the last page", () => {
    const plan = buildReedSearchPlan(config, settings({}), 250);
    expect(buildReedPageParams(plan, 200).get("resultsToTake")).toBe("50");
    expect(buildReedPageParams(plan, 200).get("resultsToSkip")).toBe("200");
  });

  it("omits empty keywords", () => {
    const plan = buildReedSearchPlan(config, settings({ keywords: "" }), 500);
    expect(buildReedPageParams(plan, 0).has("keywords")).toBe(false);
  });
});

describe("isWithinDays", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  it("keeps everything when no limit is set", () => {
    expect(isWithinDays(null, undefined, now)).toBe(true);
  });

  it("keeps recent postings and drops older or undated ones", () => {
    expect(isWithinDays(new Date("2026-12-05T00:00:00Z"), 7, now)).toBe(true);
    expect(isWithinDays(new Date("2026-11-30T00:00:00Z"), 7, now)).toBe(false);
    expect(isWithinDays(null, 7, now)).toBe(false);
  });

  it("compares by UTC calendar day, inclusive, so Reed's midnight dates are not dropped", () => {
    const noon = new Date("2026-12-10T12:00:00Z");
    expect(isWithinDays(new Date("2026-12-10T00:00:00Z"), 1, noon)).toBe(true);
    expect(isWithinDays(new Date("2026-12-09T00:00:00Z"), 1, noon)).toBe(true);
    expect(isWithinDays(new Date("2026-12-08T00:00:00Z"), 1, noon)).toBe(false);
    expect(isWithinDays(new Date("2026-12-03T00:00:00Z"), 7, noon)).toBe(true);
    expect(isWithinDays(new Date("2026-12-02T23:59:59Z"), 7, noon)).toBe(false);
  });

  it("is stable just after midnight UTC", () => {
    const justAfter = new Date("2026-12-10T00:00:01Z");
    expect(isWithinDays(new Date("2026-12-09T00:00:00Z"), 1, justAfter)).toBe(true);
  });
});

describe("reedAdapter.crawl budget", () => {
  const result = (id: number) => ({
    jobId: id,
    jobTitle: `Job ${id}`,
    jobUrl: `https://reed.example/${id}`,
    date: "10/12/2026",
  });

  function run(budget: number, totalResults: number, maxResults?: number) {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        const params = new URL(url).searchParams;
        const take = Number(params.get("resultsToTake"));
        const skip = Number(params.get("resultsToSkip"));
        const n = Math.max(0, Math.min(take, totalResults - skip));
        return { totalResults, results: Array.from({ length: n }, (_, i) => result(skip + i + 1)) };
      },
    };
    let limitReached = false;
    const ctx = {
      http,
      env: { REED_API_KEY: "k" },
      log: () => {},
      settings: settings(),
      budget,
      markLimitReached: () => {
        limitReached = true;
      },
    } as unknown as Parameters<typeof reedAdapter.crawl>[1];
    const collect = async () => {
      const out: unknown[] = [];
      for await (const b of reedAdapter.crawl({ ...config, maxResults }, ctx)) out.push(...b);
      return out;
    };
    return { collect, urls, limited: () => limitReached };
  }

  it("fetches only what is left of today's allowance and flags the cut", async () => {
    const r = run(150, 1000);
    expect(await r.collect()).toHaveLength(150);
    expect(r.urls).toHaveLength(2);
    expect(r.limited()).toBe(true);
  });

  it("does not flag the limit when the search had fewer results than the budget", async () => {
    const r = run(500, 120);
    expect(await r.collect()).toHaveLength(120);
    expect(r.limited()).toBe(false);
  });

  it("does not flag the limit when the source's own maxResults is the smaller cap", async () => {
    const r = run(500, 1000, 50);
    expect(await r.collect()).toHaveLength(50);
    expect(r.limited()).toBe(false);
  });

  it("never calls the API when the budget is zero", async () => {
    const r = run(0, 1000);
    expect(await r.collect()).toHaveLength(0);
    expect(r.urls).toHaveLength(0);
  });
});

import { describe, expect, it } from "@jest/globals";
import type { CrawlSettings as Row } from "../db";
import {
  crawlSettingsPatchSchema,
  enabledProviderTypes,
  patchToRowUpdate,
  rowToSettings,
} from "./crawl-settings";

const row: Row = {
  id: 1,
  searchKeywords: "software engineer",
  searchLocation: "London",
  searchDistanceMiles: 20,
  searchPostedWithinDays: 7,
  dailyMaxReed: 100,
  dailyMaxGreenhouse: 300,
  dailyMaxLever: 400,
  dailyMaxJsonld: 50,
  dailyMaxApify: 10,
  scheduleEnabled: true,
  scheduleCron: "0 6 * * 1,4",
  providerReed: true,
  providerGreenhouse: false,
  providerLever: true,
  providerJsonld: false,
  providerApify: false,
  updatedAt: new Date("2026-12-10T12:00:00Z"),
};

describe("rowToSettings", () => {
  it("groups columns into search, limits, schedule and providers", () => {
    expect(rowToSettings(row)).toEqual({
      search: {
        keywords: "software engineer",
        location: "London",
        distanceMiles: 20,
        postedWithinDays: 7,
      },
      limits: {
        dailyMaxPerProvider: { reed: 100, greenhouse: 300, lever: 400, jsonld: 50, apify: 10 },
      },
      schedule: { enabled: true, cron: "0 6 * * 1,4", timezone: "Europe/London" },
      providers: { reed: true, greenhouse: false, lever: true, jsonld: false, apify: false },
      updatedAt: row.updatedAt,
    });
  });

  it("lists enabled provider types", () => {
    expect(enabledProviderTypes(rowToSettings(row))).toEqual(["reed", "lever"]);
  });
});

describe("crawlSettingsPatchSchema", () => {
  it("accepts a partial patch and normalises the cron", () => {
    const parsed = crawlSettingsPatchSchema.parse({
      schedule: { cron: " 30  7 * * * " },
      search: { location: "  " },
    });
    expect(parsed.schedule?.cron).toBe("30 7 * * *");
    expect(parsed.search?.location).toBeNull();
  });

  it("allows clearing nullable search fields", () => {
    const parsed = crawlSettingsPatchSchema.parse({
      search: { distanceMiles: null, postedWithinDays: null },
    });
    expect(parsed.search).toEqual({ distanceMiles: null, postedWithinDays: null });
  });

  it.each([
    ["empty object", {}],
    ["empty sections", { search: {} }],
    ["unknown top-level key", { nope: 1 }],
    ["unknown nested key", { search: { nope: 1 } }],
    ["bad cron", { schedule: { cron: "every day" } }],
    ["too-frequent cron", { schedule: { cron: "* * * * *" } }],
    ["zero distance", { search: { distanceMiles: 0 } }],
    ["limit above the ceiling", { limits: { dailyMaxPerProvider: { reed: 1001 } } }],
    ["zero limit", { limits: { dailyMaxPerProvider: { lever: 0 } } }],
    ["fractional limit", { limits: { dailyMaxPerProvider: { lever: 1.5 } } }],
    ["unknown limit provider", { limits: { dailyMaxPerProvider: { bing: 5 } } }],
    ["old global limit", { limits: { maxResultsPerRun: 100 } }],
    ["non-boolean provider", { providers: { reed: "yes" } }],
    ["unknown provider", { providers: { bing: true } }],
    ["keywords too long", { search: { keywords: "x".repeat(201) } }],
  ])("rejects %s", (_name, body) => {
    expect(crawlSettingsPatchSchema.safeParse(body).success).toBe(false);
  });
});

describe("dailyMaxPerProvider ceiling", () => {
  it("accepts the ceiling and names the limit and provider when exceeded", () => {
    expect(
      crawlSettingsPatchSchema.safeParse({ limits: { dailyMaxPerProvider: { lever: 1000 } } })
        .success,
    ).toBe(true);
    const res = crawlSettingsPatchSchema.safeParse({
      limits: { dailyMaxPerProvider: { greenhouse: 1001 } },
    });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.message).toContain(
      "Daily limit for greenhouse cannot exceed 1000",
    );
    expect(res.error?.issues[0]?.path).toEqual(["limits", "dailyMaxPerProvider", "greenhouse"]);
  });

  it("allows changing one provider's limit on its own", () => {
    const res = crawlSettingsPatchSchema.safeParse({
      limits: { dailyMaxPerProvider: { jsonld: 5 } },
    });
    expect(res.success).toBe(true);
  });

  it("rejects an attempt to send the read-only fixed or usage blocks", () => {
    expect(
      crawlSettingsPatchSchema.safeParse({ fixed: { dailyMaxPerProviderCeiling: 99999 } }).success,
    ).toBe(false);
    expect(crawlSettingsPatchSchema.safeParse({ usage: { reed: { usedToday: 0 } } }).success).toBe(
      false,
    );
  });
});

describe("patchToRowUpdate limits", () => {
  it("maps each provider limit to its column", () => {
    const update = patchToRowUpdate({
      limits: { dailyMaxPerProvider: { reed: 10, greenhouse: 20, lever: 30, jsonld: 40 } },
    });
    expect([
      update.dailyMaxReed,
      update.dailyMaxGreenhouse,
      update.dailyMaxLever,
      update.dailyMaxJsonld,
    ]).toEqual([10, 20, 30, 40]);
  });
});

describe("patchToRowUpdate", () => {
  it("leaves untouched columns undefined and maps nulls through", () => {
    const update = patchToRowUpdate({
      search: { location: null },
      providers: { jsonld: true },
    });
    expect(update.searchLocation).toBeNull();
    expect(update.providerJsonld).toBe(true);
    expect(update.searchKeywords).toBeUndefined();
    expect(update.scheduleCron).toBeUndefined();
    expect(update.dailyMaxReed).toBeUndefined();
    expect(update.dailyMaxLever).toBeUndefined();
    expect(update.updatedAt).toBeInstanceOf(Date);
  });
});

describe("search.location validation", () => {
  it.each([
    "London",
    "Perth",
    "Edinburgh",
    "Smalltown",
    "Oxfordshire",
    "EH1 1YZ",
    "Virginia Water",
    "Canada Water, London",
    "Holland Park",
  ])("accepts the UK or unknown location %j", (location) => {
    expect(crawlSettingsPatchSchema.safeParse({ search: { location } }).success).toBe(true);
  });

  it.each(["", "   ", null])("accepts %j as blank, meaning the whole UK", (location) => {
    const res = crawlSettingsPatchSchema.safeParse({ search: { location } });
    expect(res.success).toBe(true);
    expect(res.data?.search?.location).toBeNull();
  });

  it.each([
    "Zurich",
    "Dublin, Ireland",
    "New York",
    "Remote - Europe",
    "Germany",
    "Perth, Australia",
  ])("rejects the clearly non-UK location %j with a clear message", (location) => {
    const res = crawlSettingsPatchSchema.safeParse({ search: { location } });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.message).toContain("UK");
    expect(res.error?.issues[0]?.path).toEqual(["search", "location"]);
  });
});

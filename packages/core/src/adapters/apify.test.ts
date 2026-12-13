import { describe, expect, it } from "@jest/globals";
import { APP_CONFIG } from "../config";
import { parseEnv } from "../env";
import { isUkJob } from "../normalize";
import {
  MemorySpendStore,
  RedisSpendStore,
  londonMonth,
  spendKey,
  toMicro,
  type SpendStore,
} from "../services/apify-spend";
import type { CrawlSettings } from "../services/crawl-settings";
import fixture from "./__fixtures__/apify-items.json";
import {
  apifyStatus,
  createApifyAdapter,
  datePostedWindow,
  findApifyProfile,
  sanitizeItem,
  type ApifyProfile,
} from "./apify";
import { jobsDefaultProfile } from "./apify/profiles/jobs-default";
import type { CrawlContext } from "./types";

const ACTOR = "someone~job-listings";
const NOW = new Date("2026-12-10T12:00:00Z");

const settings = (over: Partial<CrawlSettings["search"]> = {}): CrawlSettings => ({
  search: {
    keywords: "software engineer",
    location: null,
    distanceMiles: null,
    postedWithinDays: null,
    ...over,
  },
  limits: { dailyMaxPerProvider: { reed: 1, greenhouse: 1, lever: 1, jsonld: 1, apify: 10 } },
  schedule: { enabled: false, cron: "0 6 * * 1,4", timezone: "Europe/London" },
  providers: { reed: false, greenhouse: false, lever: false, jsonld: false, apify: true },
  updatedAt: NOW,
});

const configuredEnv = (over: Record<string, string | undefined> = {}) =>
  parseEnv({ APIFY_TOKEN: "tok_test", APIFY_ACTOR_ID: ACTOR, ...over });

interface Fake {
  calls: { url: string; method: string; body: unknown; auth: string | null }[];
  fetch: typeof fetch;
}

const INPUT_KEYS = ["datePosted", "keywords", "limitPerSource", "location", "scrapeCompany"];
const DATE_VALUES = ["anyTime", "past24Hours", "pastWeek", "pastMonth"];

function assertStartBody(body: unknown) {
  const b = body as Record<string, unknown>;
  expect(Object.keys(b).sort()).toEqual(INPUT_KEYS);
  expect(typeof b.keywords).toBe("string");
  expect(typeof b.location).toBe("string");
  expect(DATE_VALUES).toContain(b.datePosted);
  expect(Number.isInteger(b.limitPerSource)).toBe(true);
  expect(b.limitPerSource as number).toBeGreaterThan(0);
  expect(b.scrapeCompany).toBe(false);
}

function fakeApify(opts: {
  items?: unknown[];
  finalStatus?: string;
  usageTotalUsd?: number;
  pollsBeforeDone?: number;
  startStatus?: number;
  pollFailures?: number;
  pollFailureStatus?: number;
  pollNetworkErrors?: number;
  datasetStatus?: number;
}): Fake {
  const calls: Fake["calls"] = [];
  let polls = 0;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const impl = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const headers = new Headers(init?.headers);
    calls.push({
      url: u,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: headers.get("authorization"),
    });
    if (u.includes("/runs?")) {
      assertStartBody(JSON.parse(String(init?.body)));
      if (opts.startStatus) return json({ error: "nope" }, opts.startStatus);
      return json({ data: { id: "run1", status: "RUNNING", defaultDatasetId: "ds1" } });
    }
    if (u.includes("/actor-runs/run1/abort")) return json({ data: { id: "run1" } });
    if (u.includes("/actor-runs/run1")) {
      polls++;
      if (polls <= (opts.pollNetworkErrors ?? 0)) throw new TypeError("fetch failed");
      if (polls <= (opts.pollFailures ?? 0))
        return json({ error: "boom" }, opts.pollFailureStatus ?? 503);
      const done = polls > (opts.pollsBeforeDone ?? 0);
      return json({
        data: {
          id: "run1",
          status: done ? (opts.finalStatus ?? "SUCCEEDED") : "RUNNING",
          defaultDatasetId: "ds1",
          usageTotalUsd: opts.usageTotalUsd,
        },
      });
    }
    if (u.includes("/datasets/ds1/items")) {
      if (opts.datasetStatus) return json({ error: "boom" }, opts.datasetStatus);
      return json(opts.items ?? fixture);
    }
    throw new Error(`unexpected request ${u}`);
  };
  return { calls, fetch: impl as unknown as typeof fetch };
}

function harness(
  over: {
    store?: SpendStore;
    fake?: Fake;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
    profiles?: ApifyProfile[];
    ctx?: Partial<CrawlContext>;
  } = {},
) {
  const store = over.store ?? new MemorySpendStore();
  const fake = over.fake ?? fakeApify({});
  const adapter = createApifyAdapter({
    fetch: fake.fetch,
    sleep: over.sleep ?? (async () => undefined),
    now: over.now ?? (() => NOW),
    store: () => store,
    profiles: over.profiles,
  });
  const skips: string[] = [];
  const logs: string[] = [];
  const ctx: CrawlContext = {
    http: undefined as never,
    env: configuredEnv(),
    settings: settings(),
    budget: 10,
    lastCrawledAt: null,
    markLimitReached: () => undefined,
    skipRun: (n) => skips.push(n),
    log: (m) => logs.push(m),
    ...over.ctx,
  };
  async function run() {
    const batches = [];
    for await (const b of adapter.crawl({}, ctx)) batches.push(b);
    return batches.flat();
  }
  return { adapter, store, fake, skips, logs, run, ctx };
}

describe("profile registry", () => {
  it("defaults to the jobs-default profile and matches ids case-insensitively", () => {
    expect(findApifyProfile(undefined)?.id).toBe("jobs-default");
    expect(findApifyProfile("")?.id).toBe("jobs-default");
    expect(findApifyProfile("JOBS-Default")?.id).toBe("jobs-default");
  });

  it("returns null for an unknown profile", () => {
    expect(findApifyProfile("nope")).toBeNull();
  });

  it("counts an unknown profile as not configured", () => {
    const status = apifyStatus({
      APIFY_TOKEN: "t",
      APIFY_ACTOR_ID: ACTOR,
      APIFY_PROFILE: "nope",
    });
    expect(status).toEqual({
      configured: false,
      reason: expect.stringContaining("unknown APIFY_PROFILE"),
    });
  });

  it("names the missing variables", () => {
    expect(apifyStatus({ APIFY_TOKEN: undefined, APIFY_ACTOR_ID: ACTOR })).toMatchObject({
      configured: false,
      reason: expect.stringContaining("APIFY_TOKEN"),
    });
    expect(apifyStatus({ APIFY_TOKEN: "t", APIFY_ACTOR_ID: undefined })).toMatchObject({
      configured: false,
      reason: expect.stringContaining("APIFY_ACTOR_ID"),
    });
    expect(apifyStatus({ APIFY_TOKEN: "t", APIFY_ACTOR_ID: ACTOR }).configured).toBe(true);
  });
});

describe("default profile", () => {
  it("builds the actor input", () => {
    expect(
      jobsDefaultProfile.buildInput({
        keywords: "data engineer",
        location: "United Kingdom",
        datePostedWindow: "pastWeek",
        limit: 7,
      }),
    ).toEqual({
      keywords: "data engineer",
      location: "United Kingdom",
      datePosted: "pastWeek",
      limitPerSource: 7,
      scrapeCompany: false,
    });
  });

  it("maps an item to a draft", () => {
    const draft = jobsDefaultProfile.toDraft(fixture[0]);
    expect(draft).toMatchObject({
      sourceJobId: "9000000001",
      url: "https://jobs.example.test/view/9000000001",
      title: "Senior Backend Engineer",
      company: "Example Widgets Ltd",
      locationRaw: "London, England, United Kingdom",
      remote: "hybrid",
      employmentRaw: "Full-time",
      salary: { raw: "£70,000 - £90,000" },
      descriptionText: "Build APIs in TypeScript for Example Widgets.",
    });
    expect(draft?.postedAt?.toISOString()).toBe("2026-12-08T00:00:00.000Z");
  });

  it("handles string workplace types and an empty salary", () => {
    const draft = jobsDefaultProfile.toDraft(fixture[1]);
    expect(draft?.remote).toBe("remote");
    expect(draft?.salary).toEqual({ raw: null });
  });

  it("reads the salary from the salary field of the recorded output shape", () => {
    expect(jobsDefaultProfile.toDraft(fixture[3])?.salary).toEqual({
      raw: "£50,000 - £60,000 a year",
    });
  });

  it("prefers salary and falls back to salaryInfo when it is empty", () => {
    const base = { id: "1", link: "https://a.test", title: "t" };
    expect(jobsDefaultProfile.toDraft({ ...base, salary: "", salaryInfo: "£1" })?.salary).toEqual({
      raw: "£1",
    });
    expect(jobsDefaultProfile.toDraft({ ...base, salary: "£2", salaryInfo: "£1" })?.salary).toEqual(
      { raw: "£2" },
    );
  });

  it("returns null without an id, url or title", () => {
    expect(jobsDefaultProfile.toDraft({ title: "x", link: "https://a.test" })).toBeNull();
    expect(jobsDefaultProfile.toDraft({ id: "1", title: "x" })).toBeNull();
    expect(jobsDefaultProfile.toDraft({ id: "1", link: "https://a.test" })).toBeNull();
  });

  it("lists the person fields it strips", () => {
    expect(jobsDefaultProfile.personalFields).toEqual(
      expect.arrayContaining([
        "jobPosterName",
        "jobPosterTitle",
        "jobPosterPhoto",
        "jobPosterProfileUrl",
      ]),
    );
  });

  it("uses the Apify label", () => {
    expect(jobsDefaultProfile.sourceName).toBe("Apify");
  });
});

describe("sanitizeItem", () => {
  it("keeps only the allowed fields and drops everything about people", () => {
    const clean = sanitizeItem(fixture[0], jobsDefaultProfile)!;
    expect(Object.keys(clean).sort()).toEqual(
      [
        "_profile",
        "applyUrl",
        "companyName",
        "descriptionText",
        "employmentType",
        "id",
        "link",
        "location",
        "postedAt",
        "salaryInfo",
        "seniorityLevel",
        "title",
        "workplaceTypes",
      ].sort(),
    );
    const text = JSON.stringify(clean);
    for (const secret of [
      "Synthetic Person",
      "jobPoster",
      "person.one@example.test",
      "people.example.test",
      "Synthetic Hiring Lead",
    ])
      expect(text).not.toContain(secret);
  });

  it("drops fields outside the allow-list from a real-shaped item", () => {
    const clean = sanitizeItem(fixture[3], jobsDefaultProfile)!;
    expect(clean.salary).toBe("£50,000 - £60,000 a year");
    for (const dropped of [
      "trackingId",
      "refId",
      "companyLogo",
      "benefits",
      "descriptionHtml",
      "applicantsCount",
      "industries",
      "postedAtRelative",
    ])
      expect(clean).not.toHaveProperty(dropped);
  });

  it("keeps the source-specific profile fixture free of the removed fields", () => {
    const text = JSON.stringify(fixture);
    expect(text).not.toContain("inputUrl");
    expect(text).not.toMatch(/linked/i);
    expect(jobsDefaultProfile.keptFields.join(" ")).not.toMatch(/linked/i);
    expect(jobsDefaultProfile.keptFields).not.toContain("inputUrl");
  });

  it("removes personal keys nested inside kept fields as a safety net", () => {
    const profile: ApifyProfile = { ...jobsDefaultProfile, personalFields: [] };
    const clean = sanitizeItem(
      { id: "1", title: "t", location: { city: "x", posterName: "A B", recruiterEmail: "a@b.c" } },
      profile,
    )!;
    expect(clean.location).toEqual({ city: "x" });
  });

  it("drops a personal field even when the profile lists it as kept", () => {
    const profile: ApifyProfile = { ...jobsDefaultProfile, keptFields: ["id", "jobPosterName"] };
    expect(sanitizeItem({ id: "1", jobPosterName: "X" }, profile)).toEqual({
      id: "1",
      _profile: "jobs-default",
    });
  });

  it("rejects non-objects", () => {
    expect(sanitizeItem(null, jobsDefaultProfile)).toBeNull();
    expect(sanitizeItem([1], jobsDefaultProfile)).toBeNull();
  });
});

describe("datePostedWindow", () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms);
  const H = 3_600_000;
  it.each([
    ["never crawled", null, "pastMonth"],
    ["an hour ago", ago(H), "past24Hours"],
    ["exactly 24h", ago(24 * H), "past24Hours"],
    ["24h and a second", ago(24 * H + 1000), "pastWeek"],
    ["exactly 7 days", ago(7 * 24 * H), "pastWeek"],
    ["7 days and a second", ago(7 * 24 * H + 1000), "pastMonth"],
    ["a year ago", ago(365 * 24 * H), "pastMonth"],
  ])("%s -> %s", (_label, last, expected) => {
    expect(datePostedWindow(last as Date | null, NOW)).toBe(expected);
  });
});

describe("apify crawl", () => {
  it("calls the actor in the owner~name form when the id is given as owner/name", async () => {
    const h = harness({
      fake: fakeApify({ pollsBeforeDone: 1 }),
      ctx: {
        lastCrawledAt: null,
        budget: 10,
        env: configuredEnv({ APIFY_ACTOR_ID: "someone/job-listings" }),
      },
    });
    await h.run();
    expect(h.fake.calls[0]!.url).toContain("/acts/someone~job-listings/runs?");
  });

  it("starts the run with the capped input, polls, reads the dataset and strips people", async () => {
    const h = harness({
      fake: fakeApify({ pollsBeforeDone: 2 }),
      ctx: { lastCrawledAt: new Date(NOW.getTime() - 3 * 24 * 3_600_000), budget: 10 },
    });
    const records = await h.run();

    const start = h.fake.calls[0]!;
    expect(start.method).toBe("POST");
    expect(start.url).toContain(`/acts/${ACTOR}/runs?`);
    const q = new URL(start.url).searchParams;
    expect(q.get("maxItems")).toBe("10");
    expect(q.get("maxTotalChargeUsd")).toBe("0.0250");
    expect(start.auth).toBe("Bearer tok_test");
    expect(start.url).not.toContain("tok_test");
    expect(start.body).toEqual({
      keywords: "software engineer",
      location: "United Kingdom",
      datePosted: "pastWeek",
      limitPerSource: 10,
      scrapeCompany: false,
    });
    expect(h.fake.calls.filter((c) => c.url.includes("/actor-runs/run1"))).toHaveLength(3);
    expect(h.fake.calls.at(-1)!.url).toContain("/datasets/ds1/items");

    expect(records.map((r) => r.sourceJobId)).toEqual([
      "9000000001",
      "9000000002",
      "9000000003",
      "9000000004",
    ]);
    const stored = JSON.stringify(records.map((r) => r.payload));
    expect(stored).not.toMatch(/jobPoster|Synthetic Person|people\.example|recruiterEmail/);
  });

  it("uses the UK place from the search filter", async () => {
    const h = harness({ ctx: { settings: settings({ location: "Leeds" }) } });
    await h.run();
    expect((h.fake.calls[0]!.body as { location: string }).location).toBe("Leeds");
  });

  it("limits the run to the remaining daily allowance", async () => {
    const h = harness({ ctx: { budget: 3 } });
    await h.run();
    expect((h.fake.calls[0]!.body as { limitPerSource: number }).limitPerSource).toBe(3);
    expect(new URL(h.fake.calls[0]!.url).searchParams.get("maxItems")).toBe("3");
  });

  it("charges the results returned, not the accepted ones, plus the run cost", async () => {
    const h = harness();
    await h.run();
    const key = spendKey(londonMonth(NOW));
    expect(await h.store.get(key)).toBe(toMicro(4 * 0.002 + 0.005));
  });

  it("charges the estimate when the reported usage is lower", async () => {
    const h = harness({ fake: fakeApify({ usageTotalUsd: 0.001 }) });
    await h.run();
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(0.013));
  });

  it("charges the reported cost when it is higher than the estimate", async () => {
    const h = harness({ fake: fakeApify({ usageTotalUsd: 0.05 }) });
    await h.run();
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(0.05));
  });

  it("ignores a reported cost of zero and falls back to the estimate", async () => {
    const h = harness({ fake: fakeApify({ usageTotalUsd: 0 }) });
    await h.run();
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(0.013));
  });

  it("skips the whole run when not configured, without any request", async () => {
    const h = harness({ ctx: { env: configuredEnv({ APIFY_TOKEN: "" }) } });
    expect(await h.run()).toEqual([]);
    expect(h.skips[0]).toContain("not configured");
    expect(h.fake.calls).toHaveLength(0);
  });

  it("skips an unknown profile", async () => {
    const h = harness({ ctx: { env: configuredEnv({ APIFY_PROFILE: "nope" }) } });
    expect(await h.run()).toEqual([]);
    expect(h.skips[0]).toContain("unknown APIFY_PROFILE");
    expect(h.fake.calls).toHaveLength(0);
  });

  it("reports not configured through the adapter hook", () => {
    const { adapter } = harness();
    expect(adapter.notConfiguredReason?.(configuredEnv())).toBeNull();
    expect(adapter.notConfiguredReason?.(configuredEnv({ APIFY_ACTOR_ID: "" }))).toContain(
      "APIFY_ACTOR_ID",
    );
  });

  it("charges the worst case for a run that fails after starting", async () => {
    const h = harness({ fake: fakeApify({ finalStatus: "FAILED" }) });
    await expect(h.run()).rejects.toThrow("FAILED");
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(10 * 0.002 + 0.005));
  });

  it("charges the larger of the reported cost and the worst case after a failure", async () => {
    const h = harness({ fake: fakeApify({ finalStatus: "FAILED", usageTotalUsd: 0.5 }) });
    await expect(h.run()).rejects.toThrow("FAILED");
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(0.5));

    const low = harness({ fake: fakeApify({ finalStatus: "FAILED", usageTotalUsd: 0.001 }) });
    await expect(low.run()).rejects.toThrow("FAILED");
    expect(await low.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(10 * 0.002 + 0.005));
  });

  it("charges the worst case when reading the dataset fails", async () => {
    const h = harness({ fake: fakeApify({ datasetStatus: 500 }) });
    await expect(h.run()).rejects.toThrow("Apify API 500");
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(10 * 0.002 + 0.005));
  });

  it("retries a transient poll error without aborting the run", async () => {
    const h = harness({ fake: fakeApify({ pollFailures: 2, pollsBeforeDone: 0 }) });
    const records = await h.run();
    expect(records).toHaveLength(4);
    expect(h.fake.calls.some((c) => c.url.endsWith("/abort"))).toBe(false);
  });

  it("retries a 429 and a network TypeError, backing off 1s, 2s, 4s", async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    const h = harness({ sleep, fake: fakeApify({ pollFailures: 3, pollFailureStatus: 429 }) });
    expect(await h.run()).toHaveLength(4);
    expect(sleeps).toEqual([2000, 1000, 2000, 4000]);

    const net: number[] = [];
    const h2 = harness({
      sleep: async (ms) => void net.push(ms),
      fake: fakeApify({ pollNetworkErrors: 2 }),
    });
    expect(await h2.run()).toHaveLength(4);
    expect(net).toEqual([2000, 1000, 2000]);
    expect(h2.fake.calls.some((c) => c.url.endsWith("/abort"))).toBe(false);
  });

  it("starts the run with a fixed memory size", async () => {
    const h = harness();
    await h.run();
    expect(new URL(h.fake.calls[0]!.url).searchParams.get("memory")).toBe("512");
  });

  it("aborts after repeated poll failures and charges the worst case", async () => {
    const h = harness({ fake: fakeApify({ pollFailures: 100 }) });
    await expect(h.run()).rejects.toThrow("Apify API 503");
    expect(h.fake.calls.some((c) => c.url.endsWith("/abort"))).toBe(true);
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(10 * 0.002 + 0.005));
  });

  it("does not retry a poll rejected with a client error", async () => {
    const h = harness({ fake: fakeApify({ pollFailures: 100, pollFailureStatus: 401 }) });
    await expect(h.run()).rejects.toThrow("Apify API 401");
    expect(h.fake.calls.filter((c) => c.url.includes("waitForFinish"))).toHaveLength(1);
  });

  it("logs a spend-recording failure and still yields the records", async () => {
    const store = new MemorySpendStore();
    store.adjust = async () => {
      throw new Error("redis gone");
    };
    const h = harness({ store });
    const records = await h.run();
    expect(records).toHaveLength(4);
    expect(h.logs.join("\n")).toContain("could not record spend: redis gone");
  });

  it("charges nothing when Apify rejects the start request", async () => {
    const h = harness({ fake: fakeApify({ startStatus: 402 }) });
    await expect(h.run()).rejects.toThrow("Apify API 402");
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(0);
  });

  it("never puts the token in an error message", async () => {
    const h = harness({ fake: fakeApify({ startStatus: 401 }) });
    await expect(h.run()).rejects.not.toThrow("tok_test");
  });

  it("aborts and charges the worst case when the run does not finish in time", async () => {
    let t = NOW.getTime();
    const fake = fakeApify({ pollsBeforeDone: 1000 });
    const h = harness({
      fake,
      now: () => new Date((t += 120_000)),
    });
    await expect(h.run()).rejects.toThrow("did not finish in time");
    expect(fake.calls.some((c) => c.url.endsWith("/abort"))).toBe(true);
    expect(await h.store.get(spendKey(londonMonth(NOW)))).toBe(toMicro(10 * 0.002 + 0.005));
  });

  it("skips Apify items that have no id", async () => {
    const h = harness({ fake: fakeApify({ items: [{ title: "x" }, fixture[0]] }) });
    expect((await h.run()).map((r) => r.sourceJobId)).toEqual(["9000000001"]);
  });
});

describe("credit guard", () => {
  const key = spendKey(londonMonth(NOW));
  const worst = (limit: number, per = 0.002) => limit * per + 0.005;

  it("allows a run that fits under the budget", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(1));
    const h = harness({ store });
    await h.run();
    expect(h.skips).toEqual([]);
    expect(h.fake.calls.length).toBeGreaterThan(0);
  });

  it("refuses a run whose worst case would exceed the budget, and records why", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(4 - worst(10) + 0.001));
    const h = harness({ store });
    expect(await h.run()).toEqual([]);
    expect(h.fake.calls).toHaveLength(0);
    expect(h.skips[0]).toMatch(/credit guard.*\$3\.98 used of \$4\.00.*Run not started/);
    expect(await store.get(key)).toBe(toMicro(4 - worst(10) + 0.001));
  });

  it("allows a run that lands exactly on the budget", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(4 - worst(10)));
    const h = harness({ store });
    await h.run();
    expect(h.skips).toEqual([]);
    expect(h.fake.calls.length).toBeGreaterThan(0);
  });

  it("refuses when the month is already at the budget", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(4));
    const h = harness({ store });
    await h.run();
    expect(h.skips).toHaveLength(1);
  });

  it("starts a new counter in a new London month", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(4));
    const nextMonth = new Date("2027-01-02T09:00:00Z");
    const h = harness({ store, now: () => nextMonth });
    await h.run();
    expect(h.skips).toEqual([]);
    expect(await store.get(spendKey("2027-01"))).toBeGreaterThan(0);
    expect(await store.get(key)).toBe(toMicro(4));
  });

  it("counts a run just after local midnight in the new month during BST", () => {
    expect(londonMonth(new Date("2026-06-30T22:59:00Z"))).toBe("2026-06");
    expect(londonMonth(new Date("2026-06-30T23:00:00Z"))).toBe("2026-07");
    expect(londonMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
  });

  it("uses the profile's cost per result", async () => {
    const pricey: ApifyProfile = { ...jobsDefaultProfile, costPerResultUsd: 0.5 };
    const store = new MemorySpendStore();
    const h = harness({ store, profiles: [pricey] });
    await h.run();
    expect(h.skips[0]).toContain("credit guard");
    expect(h.fake.calls).toHaveLength(0);

    const cheap: ApifyProfile = { ...jobsDefaultProfile, costPerResultUsd: 0.0001 };
    const h2 = harness({ store, profiles: [cheap] });
    await h2.run();
    expect(h2.skips).toEqual([]);
    expect(new URL(h2.fake.calls[0]!.url).searchParams.get("maxTotalChargeUsd")).toBe("0.0060");
  });

  it("gives back the unused reservation after the run", async () => {
    const h = harness({ fake: fakeApify({ items: [fixture[0]] }) });
    await h.run();
    expect(await h.store.get(key)).toBe(toMicro(0.002 + 0.005));
  });

  it("fails closed when the counter store is unavailable", async () => {
    const broken: SpendStore = {
      get: async () => {
        throw new Error("down");
      },
      reserve: async () => {
        throw new Error("redis connection timed out");
      },
      adjust: async () => 0,
    };
    const h = harness({ store: broken });
    await h.run();
    expect(h.skips[0]).toContain("credit guard unavailable");
    expect(h.fake.calls).toHaveLength(0);
  });

  it("refuses to run, without any Apify request, when Redis cannot be reached", async () => {
    const unreachable = new RedisSpendStore(async () => {
      throw new Error("redis connection timed out after 1000ms");
    });
    const h = harness({ store: unreachable });
    expect(await h.run()).toEqual([]);
    expect(h.fake.calls).toHaveLength(0);
    expect(h.skips).toHaveLength(1);
    expect(h.skips[0]).toMatch(/credit guard unavailable.*run not started/);
  });

  it("refuses to run when a Redis command fails after connecting", async () => {
    const flaky = new RedisSpendStore(async () => ({
      eval: async () => {
        throw new Error("ECONNRESET");
      },
      get: async () => null,
    }));
    const h = harness({ store: flaky });
    expect(await h.run()).toEqual([]);
    expect(h.fake.calls).toHaveLength(0);
    expect(h.skips[0]).toContain("credit guard unavailable");
  });

  it("does not let two simultaneous runs both fit in the last of the budget", async () => {
    const store = new MemorySpendStore();
    store.values.set(key, toMicro(4 - worst(10) - 0.001));
    const a = harness({ store });
    const b = harness({ store });
    await Promise.all([a.run(), b.run()]);
    expect(a.skips.length + b.skips.length).toBe(1);
  });

  it("keeps the budget and cost model frozen in config", () => {
    expect(APP_CONFIG.apify).toMatchObject({
      costPerResultUsd: 0.002,
      costPerRunUsd: 0.005,
      monthlyBudgetUsd: 4,
    });
    expect(Object.isFrozen(APP_CONFIG.apify)).toBe(true);
    expect(APP_CONFIG.apify.budgetMarginNote).toContain("$5");
  });
});

describe("apify toDraft and UK policy", () => {
  const { adapter } = harness();
  const draftOf = (i: number) => adapter.toDraft(sanitizeItem(fixture[i], jobsDefaultProfile), {});

  it("is not a UK board, so unknown locations are dropped", () => {
    expect(adapter.ukBoard).toBe(false);
    const unknown = draftOf(0)!;
    expect(isUkJob({ locationRaw: "Somewhere", locationHints: [] }, adapter.ukBoard)).toBe(false);
    expect(isUkJob({ locationRaw: unknown.locationRaw, locationHints: [] }, adapter.ukBoard)).toBe(
      true,
    );
  });

  it("drops a US location", () => {
    const us = draftOf(2)!;
    expect(isUkJob({ locationRaw: us.locationRaw, locationHints: [] }, adapter.ukBoard)).toBe(
      false,
    );
  });

  it("maps a stored payload using the profile recorded in it", () => {
    expect(draftOf(1)?.sourceJobId).toBe("9000000002");
  });
});

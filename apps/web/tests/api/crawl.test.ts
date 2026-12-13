import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  ADMIN_USER,
  admin,
  exhaust,
  freshLimiter,
  jsonBody,
  mockEnv,
  NORMAL_USER,
  request,
  state,
} from "./helpers";

const getCrawlSettings = jest.fn<() => Promise<unknown>>();
const updateCrawlSettings = jest.fn<(patch: unknown) => Promise<unknown>>();
const startManualCrawl = jest.fn<() => Promise<unknown>>();
const requestGithubCrawl = jest.fn<() => Promise<unknown>>();
const listRuns = jest.fn<(q: unknown) => Promise<unknown>>();
const getUsage = jest.fn<() => Promise<unknown>>();
const getApifySpend = jest.fn<() => Promise<unknown>>();
const envVars: Record<string, string | undefined> = {};

let errors: typeof import("@ujc/core/errors");
let settings: typeof import("@/app/api/v1/crawl/settings/route");
let run: typeof import("@/app/api/v1/crawl/run/route");
let runs: typeof import("@/app/api/v1/crawl/runs/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  jest.doMock("@ujc/core/env", () => ({
    env: () => ({ BETTER_AUTH_URL: "http://localhost:3000", ...envVars }),
  }));
  jest.doMock("@ujc/core/services", () => ({
    ...jest.requireActual<object>("@ujc/core/services"),
    getCrawlSettings,
    updateCrawlSettings,
    startManualCrawl,
    requestGithubCrawl,
    listRuns,
    getUsage,
    getApifySpend,
  }));
  errors = await import("@ujc/core/errors");
  settings = await import("@/app/api/v1/crawl/settings/route");
  run = await import("@/app/api/v1/crawl/run/route");
  runs = await import("@/app/api/v1/crawl/runs/route");
});

beforeEach(async () => {
  await freshLimiter();
  state.user = ADMIN_USER;
  for (const m of [
    getCrawlSettings,
    updateCrawlSettings,
    startManualCrawl,
    requestGithubCrawl,
    listRuns,
    getUsage,
  ])
    m.mockReset();
  getUsage.mockResolvedValue(usage);
  getApifySpend.mockReset();
  getApifySpend.mockResolvedValue(apifySpend);
  delete envVars.APIFY_TOKEN;
  delete envVars.APIFY_ACTOR_ID;
  delete envVars.CRAWL_RUNNER;
});

const sample = {
  search: {
    keywords: "software engineer",
    location: null,
    distanceMiles: null,
    postedWithinDays: null,
  },
  limits: {
    dailyMaxPerProvider: { reed: 200, greenhouse: 500, lever: 500, jsonld: 200, apify: 10 },
  },
  schedule: { enabled: false, cron: "0 6 * * 1,4", timezone: "Europe/London" },
  providers: { reed: true, greenhouse: true, lever: true, jsonld: false, apify: false },
  updatedAt: "2026-12-10T12:00:00.000Z",
};

const fixed = { dailyMaxPerProviderCeiling: 1000 };
const apifySpend = { usedUsd: 1.25, budgetUsd: 4, month: "2026-12" };

const usageEntry = (limit: number, usedToday: number) => ({
  usedToday,
  limit,
  remaining: Math.max(0, limit - usedToday),
  resetsAt: "2026-12-11T00:00:00.000Z",
});
const usage = {
  reed: usageEntry(200, 120),
  greenhouse: usageEntry(500, 0),
  lever: usageEntry(500, 500),
  jsonld: usageEntry(200, 0),
  apify: usageEntry(10, 0),
};

const endpoints = {
  "GET /crawl/settings": () => settings.GET(request("/api/v1/crawl/settings"), undefined),
  "PATCH /crawl/settings": () =>
    settings.PATCH(
      request("/api/v1/crawl/settings", jsonBody({ limits: { dailyMaxPerProvider: { reed: 5 } } })),
      undefined,
    ),
  "POST /crawl/run": () => run.POST(request("/api/v1/crawl/run", { method: "POST" }), undefined),
  "GET /crawl/runs": () => runs.GET(request("/api/v1/crawl/runs"), undefined),
};

describe("admin access", () => {
  const untouched = () => {
    expect(getCrawlSettings).not.toHaveBeenCalled();
    expect(updateCrawlSettings).not.toHaveBeenCalled();
    expect(startManualCrawl).not.toHaveBeenCalled();
    expect(listRuns).not.toHaveBeenCalled();
  };

  it.each(Object.keys(endpoints))("%s returns 401 when signed out", async (name) => {
    state.user = null;
    const res = await endpoints[name as keyof typeof endpoints]();
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
    untouched();
  });

  it.each(Object.keys(endpoints))("%s returns 403 for a signed-in non-admin", async (name) => {
    state.user = NORMAL_USER;
    const res = await endpoints[name as keyof typeof endpoints]();
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    untouched();
  });

  it("lets an admin through", async () => {
    getCrawlSettings.mockResolvedValue(sample);
    const res = await settings.GET(request("/api/v1/crawl/settings"), undefined);
    expect(res.status).toBe(200);
  });

  it("ignores a leftover bearer token", async () => {
    state.user = null;
    const res = await settings.GET(
      request("/api/v1/crawl/settings", { headers: { authorization: "Bearer anything" } }),
      undefined,
    );
    expect(res.status).toBe(401);
  });
});

describe("GET /api/v1/crawl/settings", () => {
  it("returns the settings", async () => {
    getCrawlSettings.mockResolvedValue(sample);
    const res = await settings.GET(admin("/api/v1/crawl/settings"), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ...sample,
      usage,
      apifySpend,
      apifyConfigured: false,
      crawlRunner: "queue",
      workflowSchedule: null,
      fixed,
    });
  });

  it("shows the workflow schedule, read-only, when crawls run on GitHub Actions", async () => {
    envVars.CRAWL_RUNNER = "github";
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.crawlRunner).toBe("github");
    expect(body.workflowSchedule).toEqual({
      cron: "0 6 * * 1,4",
      timezone: "UTC",
      file: ".github/workflows/crawl.yml",
    });
  });

  it("reports the Apify spend estimate and that the connector is configured", async () => {
    envVars.APIFY_TOKEN = "tok";
    const { APIFY_PROFILES } = await import("@ujc/core/adapters");
    envVars.APIFY_ACTOR_ID = APIFY_PROFILES[0]!.actorIds[0];
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.apifyConfigured).toBe(true);
    expect(body.apifySpend).toEqual(apifySpend);
  });

  it("reports not configured for an actor without a profile", async () => {
    envVars.APIFY_TOKEN = "tok";
    envVars.APIFY_ACTOR_ID = "someone/else";
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.apifyConfigured).toBe(false);
  });

  it("reports Apify as configured in github mode, and a null spend when the web has no Redis", async () => {
    envVars.CRAWL_RUNNER = "github";
    getApifySpend.mockResolvedValue({ ...apifySpend, usedUsd: null });
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.apifyConfigured).toBe(true);
    expect(body.apifySpend.usedUsd).toBeNull();
  });

  it("returns a null spend when Redis is unreachable", async () => {
    getApifySpend.mockResolvedValue({ ...apifySpend, usedUsd: null });
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.apifySpend.usedUsd).toBeNull();
  });

  it("includes read-only usage per provider with the reset time", async () => {
    getCrawlSettings.mockResolvedValue(sample);
    const body = await (await settings.GET(admin("/api/v1/crawl/settings"), undefined)).json();
    expect(body.usage.reed).toEqual({
      usedToday: 120,
      limit: 200,
      remaining: 80,
      resetsAt: "2026-12-11T00:00:00.000Z",
    });
    expect(body.usage.lever.remaining).toBe(0);
  });

  it("returns 429 after 60 reads", async () => {
    getCrawlSettings.mockResolvedValue(sample);
    const { last } = await exhaust(
      () => settings.GET(admin("/api/v1/crawl/settings"), undefined),
      60,
    );
    expect(last.status).toBe(429);
  });
});

describe("PATCH /api/v1/crawl/settings", () => {
  const patch = (body: unknown) =>
    settings.PATCH(admin("/api/v1/crawl/settings", jsonBody(body)), undefined);

  it("validates and applies a partial update", async () => {
    updateCrawlSettings.mockResolvedValue(sample);
    const res = await patch({
      schedule: { enabled: true, cron: " 0  7 * * * " },
      search: { location: "Leeds" },
    });
    expect(res.status).toBe(200);
    expect(updateCrawlSettings).toHaveBeenCalledWith({
      schedule: { enabled: true, cron: "0 7 * * *" },
      search: { location: "Leeds" },
    });
    expect(res.headers.get("X-RateLimit-Limit")).toBe("10");
  });

  it("rejects a schedule change with 400 when the schedule lives in the workflow", async () => {
    envVars.CRAWL_RUNNER = "github";
    for (const schedule of [{ enabled: true }, { cron: "0 7 * * *" }]) {
      const res = await patch({ schedule });
      expect(res.status).toBe(400);
      const error = (await res.json()).error;
      expect(error.code).toBe("schedule_managed_by_workflow");
      expect(error.message).toContain(".github/workflows/crawl.yml");
    }
    expect(updateCrawlSettings).not.toHaveBeenCalled();
  });

  it("keeps the other settings editable when the schedule lives in the workflow", async () => {
    envVars.CRAWL_RUNNER = "github";
    updateCrawlSettings.mockResolvedValue({ ...sample, scheduleSync: "ok" });
    const res = await patch({
      search: { keywords: "nurse" },
      limits: { dailyMaxPerProvider: { reed: 50 } },
      providers: { lever: false },
    });
    expect(res.status).toBe(200);
    expect(updateCrawlSettings).toHaveBeenCalledTimes(1);
    expect((await res.json()).crawlRunner).toBe("github");
  });

  it("still accepts a schedule change with the queue runner", async () => {
    envVars.CRAWL_RUNNER = "queue";
    updateCrawlSettings.mockResolvedValue({ ...sample, scheduleSync: "ok" });
    const res = await patch({ schedule: { enabled: true } });
    expect(res.status).toBe(200);
  });

  it("rejects switching Apify on when it is not configured", async () => {
    getCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: true } });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("apify_not_configured");
    expect(updateCrawlSettings).not.toHaveBeenCalled();
  });

  it("rejects switching Apify on for an actor without a profile", async () => {
    envVars.APIFY_TOKEN = "tok";
    envVars.APIFY_ACTOR_ID = "someone/else";
    getCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: true } });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("apify_not_configured");
  });

  it("accepts a full settings save that keeps Apify on while it is not configured", async () => {
    const stored = { ...sample, providers: { ...sample.providers, apify: true } };
    getCrawlSettings.mockResolvedValue(stored);
    updateCrawlSettings.mockResolvedValue(stored);
    const res = await patch({
      search: { keywords: "nurse", location: null },
      limits: sample.limits,
      providers: stored.providers,
    });
    expect(res.status).toBe(200);
    expect(updateCrawlSettings).toHaveBeenCalledTimes(1);
  });

  it("lets an admin switch Apify off while it is not configured", async () => {
    updateCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: false } });
    expect(res.status).toBe(200);
    expect(updateCrawlSettings).toHaveBeenCalledWith({ providers: { apify: false } });
  });

  it("lets an admin switch Apify on in github mode without Apify variables on the web", async () => {
    envVars.CRAWL_RUNNER = "github";
    getCrawlSettings.mockResolvedValue(sample);
    updateCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: true } });
    expect(res.status).toBe(200);
    expect(updateCrawlSettings).toHaveBeenCalledWith({ providers: { apify: true } });
  });

  it("keeps the queue-mode check when CRAWL_RUNNER is explicitly queue", async () => {
    envVars.CRAWL_RUNNER = "queue";
    getCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: true } });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("apify_not_configured");
  });

  it("lets an admin switch Apify on when it is configured", async () => {
    const { APIFY_PROFILES } = await import("@ujc/core/adapters");
    envVars.APIFY_TOKEN = "tok";
    envVars.APIFY_ACTOR_ID = APIFY_PROFILES[0]!.actorIds[0];
    updateCrawlSettings.mockResolvedValue(sample);
    const res = await patch({ providers: { apify: true } });
    expect(res.status).toBe(200);
  });

  it("returns 200 with scheduleSync pending when the scheduler sync failed after saving", async () => {
    updateCrawlSettings.mockResolvedValue({ ...sample, scheduleSync: "pending" });
    const res = await patch({ search: { keywords: "nurse" } });
    expect(res.status).toBe(200);
    expect((await res.json()).scheduleSync).toBe("pending");
  });

  it.each([
    ["impossible date cron", { schedule: { cron: "0 6 31 4 *" } }],
    ["minute list cron", { schedule: { cron: "0,5,10 * * * *" } }],
    ["invalid cron", { schedule: { cron: "not a cron" } }],
    ["limit above the ceiling", { limits: { dailyMaxPerProvider: { reed: 1001 } } }],
    ["zero limit", { limits: { dailyMaxPerProvider: { reed: 0 } } }],
    ["fractional limit", { limits: { dailyMaxPerProvider: { lever: 2.5 } } }],
    ["old global limit", { limits: { maxResultsPerRun: 100 } }],
    ["usage in the body", { usage: { reed: { usedToday: 0 } } }],
    ["too frequent cron", { schedule: { cron: "* * * * *" } }],
    ["empty body", {}],
    ["unknown field", { hello: 1 }],
    ["wrong type", { limits: { dailyMaxPerProvider: { reed: "many" } } }],
    ["out of range", { search: { distanceMiles: 9999 } }],
  ])("returns 400 for %s", async (_name, body) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("invalid_input");
    expect(updateCrawlSettings).not.toHaveBeenCalled();
  });

  it("names the limit and the provider in the 400 message and includes fixed and usage in 200 responses", async () => {
    const bad = await patch({ limits: { dailyMaxPerProvider: { lever: 5000 } } });
    expect(bad.status).toBe(400);
    const details = (await bad.json()).error.details as { path: string; message: string }[];
    expect(details[0]).toMatchObject({ path: "limits.dailyMaxPerProvider.lever" });
    expect(details[0]!.message).toContain("Daily limit for lever cannot exceed 1000");
    updateCrawlSettings.mockResolvedValue({ ...sample, scheduleSync: "ok" });
    const ok = await patch({ limits: { dailyMaxPerProvider: { lever: 1000 } } });
    const okBody = await ok.json();
    expect(okBody.fixed).toEqual(fixed);
    expect(okBody.usage).toEqual(usage);
  });

  it("returns 400 for a body that is not JSON", async () => {
    const res = await settings.PATCH(
      admin("/api/v1/crawl/settings", { method: "PATCH", body: "{nope" }),
      undefined,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_json");
  });

  it("returns 429 after 10 writes", async () => {
    updateCrawlSettings.mockResolvedValue(sample);
    const { last, all } = await exhaust(
      () => patch({ limits: { dailyMaxPerProvider: { reed: 5 } } }),
      10,
    );
    expect(all.slice(0, 10).every((r) => r.status === 200)).toBe(true);
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("rate limits before checking the session so guessing is throttled", async () => {
    const { last } = await exhaust(
      () => settings.PATCH(request("/api/v1/crawl/settings", jsonBody({})), undefined),
      10,
    );
    expect(last.status).toBe(429);
  });
});

describe("POST /api/v1/crawl/run", () => {
  const post = () => run.POST(admin("/api/v1/crawl/run", { method: "POST" }), undefined);

  it("returns 202 with the run ids", async () => {
    startManualCrawl.mockResolvedValue({
      runs: [
        { runId: 11, sourceKey: "reed-software" },
        { runId: 12, sourceKey: "lever-spotify" },
      ],
      skipped: [],
    });
    const res = await post();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({
      runner: "queue",
      message: "Queued 2 crawl(s). Watch them on the Runs page.",
      runIds: [11, 12],
      runs: [
        { runId: 11, sourceKey: "reed-software" },
        { runId: 12, sourceKey: "lever-spotify" },
      ],
      skipped: [],
    });
  });

  it("lists providers left out for their daily limit", async () => {
    startManualCrawl.mockResolvedValue({
      runs: [{ runId: 11, sourceKey: "reed-software" }],
      skipped: [
        {
          provider: "lever",
          reason: "daily_limit_reached",
          resetsAt: new Date("2026-12-11T00:00:00Z"),
        },
      ],
    });
    const res = await post();
    expect(res.status).toBe(202);
    expect((await res.json()).skipped).toEqual([
      { provider: "lever", reason: "daily_limit_reached", resetsAt: "2026-12-11T00:00:00.000Z" },
    ]);
  });

  it("returns 409 daily_limit_reached with details per provider when everything is exhausted", async () => {
    const details = [
      { provider: "reed", reason: "daily_limit_reached", limit: 200, usedToday: 200 },
    ];
    startManualCrawl.mockRejectedValue(
      new errors.ConflictError(
        "Every enabled provider has used its daily limit.",
        "daily_limit_reached",
        details,
      ),
    );
    const res = await post();
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("daily_limit_reached");
    expect(body.error.details).toEqual(details);
  });

  it("returns 409 when a crawl is already queued or running", async () => {
    startManualCrawl.mockRejectedValue(
      new errors.ConflictError("A crawl is already running", "crawl_in_progress"),
    );
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("crawl_in_progress");
  });

  it("returns 400 when no provider is enabled", async () => {
    startManualCrawl.mockRejectedValue(new errors.BadRequestError("none", "no_providers_enabled"));
    const res = await post();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("no_providers_enabled");
  });

  it("returns 503 when the queue is unreachable", async () => {
    startManualCrawl.mockRejectedValue(
      new errors.ServiceUnavailableError("queue down", "queue_unavailable"),
    );
    const res = await post();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("queue_unavailable");
  });

  describe("with CRAWL_RUNNER=github", () => {
    beforeEach(() => {
      envVars.CRAWL_RUNNER = "github";
    });

    it("requests the workflow instead of queueing and tells the admin where to look", async () => {
      requestGithubCrawl.mockResolvedValue({ skipped: [], message: "Crawl requested on GitHub." });
      const res = await post();
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({
        runner: "github",
        runIds: [],
        runs: [],
        skipped: [],
        message: "Crawl requested on GitHub.",
      });
      expect(startManualCrawl).not.toHaveBeenCalled();
    });

    it("returns 409 when a crawl is already queued or running", async () => {
      requestGithubCrawl.mockRejectedValue(
        new errors.ConflictError("A crawl is already queued or running", "crawl_in_progress"),
      );
      const res = await post();
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("crawl_in_progress");
    });

    it("returns 503 when the token or repository is missing", async () => {
      requestGithubCrawl.mockRejectedValue(
        new errors.ServiceUnavailableError("not configured", "github_not_configured"),
      );
      const res = await post();
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("github_not_configured");
    });

    it("returns 503 when GitHub rejects the request", async () => {
      requestGithubCrawl.mockRejectedValue(
        new errors.ServiceUnavailableError("GitHub refused (HTTP 401)", "github_dispatch_failed"),
      );
      const res = await post();
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("github_dispatch_failed");
    });
  });

  it("returns 429 after 10 writes", async () => {
    startManualCrawl.mockResolvedValue({ runs: [], skipped: [] });
    const { last } = await exhaust(post, 10);
    expect(last.status).toBe(429);
  });
});

describe("GET /api/v1/crawl/runs", () => {
  const empty = { data: [], page: 1, pageSize: 20, total: 0 };

  it("lists runs and forwards filters", async () => {
    listRuns.mockResolvedValue(empty);
    const res = await runs.GET(
      admin("/api/v1/crawl/runs?status=failed&page=2&pageSize=500"),
      undefined,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(empty);
    expect(listRuns).toHaveBeenCalledWith({ status: "failed", page: 2, pageSize: 100 });
  });

  it("uses defaults", async () => {
    listRuns.mockResolvedValue(empty);
    await runs.GET(admin("/api/v1/crawl/runs"), undefined);
    expect(listRuns).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
  });

  it.each(["status=done", "page=0", "pageSize=0", "page=x"])("returns 400 for %s", async (qs) => {
    const res = await runs.GET(admin(`/api/v1/crawl/runs?${qs}`), undefined);
    expect(res.status).toBe(400);
    expect(listRuns).not.toHaveBeenCalled();
  });

  it("returns 429 after 60 reads", async () => {
    listRuns.mockResolvedValue(empty);
    const { last } = await exhaust(() => runs.GET(admin("/api/v1/crawl/runs"), undefined), 60);
    expect(last.status).toBe(429);
  });
});

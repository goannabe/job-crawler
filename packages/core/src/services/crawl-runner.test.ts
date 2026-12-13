import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { APP_CONFIG } from "../config";
import { ConflictError } from "../errors";

const TOKEN = "github_pat_SECRET_TOKEN_VALUE";
const baseEnv = {
  GITHUB_DISPATCH_TOKEN: TOKEN,
  GITHUB_REPOSITORY: "owner/repo",
  GITHUB_CRAWL_WORKFLOW: "crawl.yml",
  GITHUB_CRAWL_REF: "main",
};

type Call = {
  url: string;
  init: { method: string; headers: Record<string, string>; body: string };
};

function fakeFetch(status: number | Error) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: Call["init"]) => {
    calls.push({ url, init });
    if (status instanceof Error) throw status;
    return { status };
  };
  return { fetch, calls };
}

const planManualCrawl = jest.fn<() => Promise<unknown>>();
const findFirst = jest.fn<(args: unknown) => Promise<unknown>>();

async function load() {
  jest.resetModules();
  jest.doMock("./crawl", () => ({ planManualCrawl }));
  jest.doMock("../db", () => ({ getDb: () => ({ crawlRun: { findFirst } }) }));
  return import("./crawl-runner");
}

beforeEach(() => {
  planManualCrawl.mockReset();
  findFirst.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("crawlRunner", () => {
  it("defaults to the queue and only switches on an explicit github", async () => {
    const { crawlRunner } = await load();
    expect(crawlRunner({})).toBe("queue");
    expect(crawlRunner({ CRAWL_RUNNER: "queue" })).toBe("queue");
    expect(crawlRunner({ CRAWL_RUNNER: "github" })).toBe("github");
  });

  it("exposes the workflow schedule from one config constant", async () => {
    const { workflowSchedule } = await load();
    expect(workflowSchedule()).toEqual({
      cron: "0 6 * * 1,4",
      timezone: "UTC",
      file: ".github/workflows/crawl.yml",
    });
    expect(APP_CONFIG.crawl.workflowCron).toBe("0 6 * * 1,4");
  });
});

describe("dispatchGithubCrawl", () => {
  it("posts to the workflow dispatches endpoint with the ref and no inputs", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    await dispatchGithubCrawl({}, { env: baseEnv, fetch: f.fetch });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe(
      "https://api.github.com/repos/owner/repo/actions/workflows/crawl.yml/dispatches",
    );
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(f.calls[0]!.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(f.calls[0]!.init.headers.Accept).toBe("application/vnd.github+json");
    expect(JSON.parse(f.calls[0]!.init.body)).toEqual({ ref: "main", inputs: {} });
  });

  it("passes the source key as a workflow input", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    await dispatchGithubCrawl({ source: "lever-spotify" }, { env: baseEnv, fetch: f.fetch });
    expect(JSON.parse(f.calls[0]!.init.body)).toEqual({
      ref: "main",
      inputs: { source: "lever-spotify" },
    });
  });

  it("uses the configured workflow file and ref", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    await dispatchGithubCrawl(
      {},
      {
        env: {
          ...baseEnv,
          GITHUB_CRAWL_WORKFLOW: "nightly crawl.yml",
          GITHUB_CRAWL_REF: "release",
        },
        fetch: f.fetch,
      },
    );
    expect(f.calls[0]!.url).toContain("/workflows/nightly%20crawl.yml/dispatches");
    expect(JSON.parse(f.calls[0]!.init.body).ref).toBe("release");
  });

  it.each([
    ["token", { GITHUB_DISPATCH_TOKEN: undefined }],
    ["repository", { GITHUB_REPOSITORY: undefined }],
  ])(
    "returns a 503-style error without calling GitHub when the %s is missing",
    async (_n, over) => {
      const { dispatchGithubCrawl } = await load();
      const f = fakeFetch(204);
      const err = await dispatchGithubCrawl(
        {},
        { env: { ...baseEnv, ...over }, fetch: f.fetch },
      ).catch((e) => e);
      expect(err.name).toBe("ServiceUnavailableError");
      expect(err.code).toBe("github_not_configured");
      expect(f.calls).toHaveLength(0);
    },
  );

  it("rejects a repository that is not owner/repo", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    const err = await dispatchGithubCrawl(
      {},
      { env: { ...baseEnv, GITHUB_REPOSITORY: "../evil" }, fetch: f.fetch },
    ).catch((e) => e);
    expect(err.code).toBe("github_not_configured");
    expect(f.calls).toHaveLength(0);
  });

  it("rejects an odd source key without calling GitHub", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    await expect(
      dispatchGithubCrawl({ source: "a b; rm -rf" }, { env: baseEnv, fetch: f.fetch }),
    ).rejects.toMatchObject({ name: "BadRequestError", code: "invalid_source_key" });
    expect(f.calls).toHaveLength(0);
  });

  it.each([".hidden", "_x", "-x", "--all", "a".repeat(101), ""])(
    "rejects source key %j that the workflow would refuse",
    async (key) => {
      const { dispatchGithubCrawl } = await load();
      const f = fakeFetch(204);
      await expect(
        dispatchGithubCrawl({ source: key }, { env: baseEnv, fetch: f.fetch }),
      ).rejects.toMatchObject({ code: "invalid_source_key" });
      expect(f.calls).toHaveLength(0);
    },
  );

  it("accepts a key with dots, hyphens and underscores after the first character", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(204);
    await dispatchGithubCrawl({ source: "a.b_c-1" }, { env: baseEnv, fetch: f.fetch });
    expect(f.calls).toHaveLength(1);
  });

  it.each([401, 403, 404, 422, 500])(
    "turns GitHub status %i into a 503-style error that never contains the token",
    async (status) => {
      const { dispatchGithubCrawl } = await load();
      const f = fakeFetch(status);
      const err = await dispatchGithubCrawl({}, { env: baseEnv, fetch: f.fetch }).catch((e) => e);
      expect(err.name).toBe("ServiceUnavailableError");
      expect(err.code).toBe("github_dispatch_failed");
      expect(err.message).toContain(String(status));
      expect(err.message).not.toContain(TOKEN);
      const logged = (console.error as jest.Mock).mock.calls.flat().join(" ");
      expect(logged).not.toContain(TOKEN);
    },
  );

  it("turns a network error into a 503-style error without leaking the cause or token", async () => {
    const { dispatchGithubCrawl } = await load();
    const f = fakeFetch(new Error(`connect failed for Bearer ${TOKEN}`));
    const err = await dispatchGithubCrawl({}, { env: baseEnv, fetch: f.fetch }).catch((e) => e);
    expect(err.name).toBe("ServiceUnavailableError");
    expect(err.code).toBe("github_dispatch_failed");
    expect(err.message).not.toContain(TOKEN);
    expect((console.error as jest.Mock).mock.calls.flat().join(" ")).not.toContain(TOKEN);
  });
});

describe("requestGithubCrawl", () => {
  it("checks the plan and the active runs, then dispatches", async () => {
    const { requestGithubCrawl, GITHUB_REQUESTED_MESSAGE } = await load();
    const skipped = [{ provider: "lever", reason: "daily_limit_reached", resetsAt: new Date(0) }];
    planManualCrawl.mockResolvedValue({ sources: [{ id: 1, key: "a" }], skipped });
    findFirst.mockResolvedValue(null);
    const f = fakeFetch(204);
    const res = await requestGithubCrawl({}, { env: baseEnv, fetch: f.fetch });
    expect(res).toEqual({ skipped, message: GITHUB_REQUESTED_MESSAGE });
    expect(GITHUB_REQUESTED_MESSAGE).toMatch(/within about a minute/);
    expect(f.calls).toHaveLength(1);
  });

  it("answers 409-style and does not dispatch when a crawl is already queued or running", async () => {
    const { requestGithubCrawl } = await load();
    planManualCrawl.mockResolvedValue({ sources: [], skipped: [] });
    findFirst.mockResolvedValue({ id: 42 });
    const f = fakeFetch(204);
    const err = await requestGithubCrawl({}, { env: baseEnv, fetch: f.fetch }).catch((e) => e);
    expect(err.name).toBe("ConflictError");
    expect(err.code).toBe("crawl_in_progress");
    expect(err.message).toContain("42");
    expect(f.calls).toHaveLength(0);
  });

  it("lets the plan errors through (no providers, daily limits) before dispatching", async () => {
    const { requestGithubCrawl } = await load();
    planManualCrawl.mockRejectedValue(new ConflictError("limits", "daily_limit_reached"));
    const f = fakeFetch(204);
    await expect(requestGithubCrawl({}, { env: baseEnv, fetch: f.fetch })).rejects.toMatchObject({
      code: "daily_limit_reached",
    });
    expect(f.calls).toHaveLength(0);
  });

  it("scopes the active check to one source and skips the plan when a source is given", async () => {
    const { requestGithubCrawl } = await load();
    findFirst.mockResolvedValue(null);
    const f = fakeFetch(204);
    await requestGithubCrawl({ source: "gh-a" }, { env: baseEnv, fetch: f.fetch });
    expect(planManualCrawl).not.toHaveBeenCalled();
    expect(JSON.stringify(findFirst.mock.calls[0])).toContain('"key":"gh-a"');
  });

  it("does not dispatch when GitHub is not configured and reports 503", async () => {
    const { requestGithubCrawl } = await load();
    planManualCrawl.mockResolvedValue({ sources: [], skipped: [] });
    findFirst.mockResolvedValue(null);
    await expect(
      requestGithubCrawl({}, { env: { ...baseEnv, GITHUB_DISPATCH_TOKEN: undefined } }),
    ).rejects.toMatchObject({ code: "github_not_configured" });
  });
});

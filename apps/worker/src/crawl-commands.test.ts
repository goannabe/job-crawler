import { describe, expect, it, jest } from "@jest/globals";
import {
  parseCrawlArgs,
  runDispatchCommand,
  runInlineCommand,
  withDefaults,
  type DispatchCommandDeps,
  type InlineCommandDeps,
} from "./crawl-commands";

const ok = (sourceKey: string) => ({
  sourceKey,
  runId: 1,
  outcome: "succeeded" as const,
  processed: 3,
  skipped: 1,
});
const bad = (sourceKey: string) => ({
  sourceKey,
  runId: 2,
  outcome: "failed" as const,
  processed: 0,
  skipped: 0,
  error: "boom",
});

function deps(over: Partial<InlineCommandDeps> = {}) {
  const logs: string[] = [];
  const d = withDefaults(
    async (key) => ({ id: 7, key }),
    (m) => logs.push(m),
    { trigger: () => "github-actions", ...over },
  );
  return { d, logs };
}

describe("runInlineCommand", () => {
  it("exits 0 when every source succeeds", async () => {
    const crawlAll = jest.fn<InlineCommandDeps["crawlAll"]>(async () => ({
      results: [ok("a"), ok("b")],
      failed: 0,
    }));
    const { d, logs } = deps({ crawlAll });
    expect(await runInlineCommand({ all: true }, d)).toBe(0);
    expect(crawlAll).toHaveBeenCalledWith("github-actions");
    expect(logs.at(-1)).toContain("2 of 2 source(s) ok, 0 failed");
  });

  it("exits non-zero when any source failed, after listing all of them", async () => {
    const { d, logs } = deps({
      crawlAll: async () => ({ results: [ok("a"), bad("b"), ok("c")], failed: 1 }),
    });
    expect(await runInlineCommand({ all: true }, d)).toBe(1);
    expect(logs).toContain("b: FAILED, boom");
    expect(logs.at(-1)).toContain("2 of 3 source(s) ok, 1 failed");
  });

  it("does not treat a source that is already running as a failure", async () => {
    const { d, logs } = deps({
      crawlAll: async () => ({
        results: [{ ...ok("a"), outcome: "already_active" as const }],
        failed: 0,
      }),
    });
    expect(await runInlineCommand({ all: true }, d)).toBe(0);
    expect(logs[0]).toContain("already in flight");
  });

  it("runs a single source by key and reflects its result in the exit code", async () => {
    const crawlOne = jest.fn<InlineCommandDeps["crawlOne"]>(async (s) => ok(s.key));
    const first = deps({ crawlOne });
    expect(await runInlineCommand({ key: "gh-a", all: false }, first.d)).toBe(0);
    expect(crawlOne).toHaveBeenCalledWith({ id: 7, key: "gh-a" }, "github-actions");
    const second = deps({ crawlOne: async (s) => bad(s.key) });
    expect(await runInlineCommand({ key: "gh-a", all: false }, second.d)).toBe(1);
  });

  it("propagates an unknown source key", async () => {
    const { d } = deps({
      findSource: async () => {
        throw new Error('No source with key "nope"');
      },
    });
    await expect(runInlineCommand({ key: "nope", all: false }, d)).rejects.toThrow("No source");
  });
});

describe("parseCrawlArgs", () => {
  const parse = (args: string[], runner: "queue" | "github" = "queue") =>
    parseCrawlArgs(args, runner);

  it("accepts the documented forms", () => {
    expect(parse(["--all", "--inline"]).ok).toBe(true);
    expect(parse(["greenhouse-monzo", "--inline"]).ok).toBe(true);
    expect(parse(["--all", "--fresh-only", "30"])).toMatchObject({
      ok: true,
      value: { key: undefined, freshMinutes: 30 },
    });
    expect(parse(["--list"]).ok).toBe(true);
  });

  it("rejects --inline without --all or a source key", () => {
    expect(parse(["--inline"])).toMatchObject({ ok: false });
    expect((parse(["--inline"]) as { error: string }).error).toContain("--inline needs");
  });

  it("rejects --fresh-only with --inline", () => {
    const r = parse(["--all", "--inline", "--fresh-only", "5"]);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("--fresh-only");
  });

  it("rejects --fresh-only in github mode", () => {
    expect(parse(["--all", "--fresh-only", "5"], "github")).toMatchObject({ ok: false });
    expect(parse(["--all", "--fresh-only", "5"], "queue").ok).toBe(true);
  });

  it("rejects unknown options and a stray --dry-run", () => {
    expect((parse(["--nope"]) as { error: string }).error).toContain("Unknown option: --nope");
    expect((parse(["--all", "--dry-run"]) as { error: string }).error).toContain("--dry-run");
  });

  it("does not mistake the --fresh-only number for a source key", () => {
    expect(parse(["--all", "--fresh-only", "60"])).toMatchObject({ value: { key: undefined } });
  });
});

describe("runDispatchCommand", () => {
  function setup(runner: "queue" | "github") {
    const logs: string[] = [];
    const requestGithub = jest.fn<DispatchCommandDeps["requestGithub"]>(async () => ({
      message: "requested",
    }));
    const enqueueAll = jest.fn<DispatchCommandDeps["enqueueAll"]>(async () => [
      { alreadyActive: false },
      { alreadyActive: true },
    ]);
    const enqueueOne = jest.fn<DispatchCommandDeps["enqueueOne"]>(async () => ({
      runId: 9,
      alreadyActive: false,
    }));
    const deps: DispatchCommandDeps = {
      runner,
      findSource: async (key) => ({ id: 3, key }),
      requestGithub,
      enqueueAll,
      enqueueOne,
      log: (m) => logs.push(m),
    };
    return { deps, logs, requestGithub, enqueueAll, enqueueOne };
  }

  it("github mode: --all requests the workflow without a source and does not enqueue", async () => {
    const s = setup("github");
    await runDispatchCommand({ all: true, freshMinutes: 0 }, s.deps);
    expect(s.requestGithub).toHaveBeenCalledWith({});
    expect(s.enqueueAll).not.toHaveBeenCalled();
    expect(s.logs).toEqual(["requested"]);
  });

  it("github mode: a source key is passed as the workflow source input", async () => {
    const s = setup("github");
    await runDispatchCommand({ key: "lever-spotify", all: false, freshMinutes: 0 }, s.deps);
    expect(s.requestGithub).toHaveBeenCalledWith({ source: "lever-spotify" });
    expect(s.enqueueOne).not.toHaveBeenCalled();
  });

  it("github mode: an unknown source key fails before calling GitHub", async () => {
    const s = setup("github");
    s.deps.findSource = async () => {
      throw new Error("No source");
    };
    await expect(
      runDispatchCommand({ key: "nope", all: false, freshMinutes: 0 }, s.deps),
    ).rejects.toThrow("No source");
    expect(s.requestGithub).not.toHaveBeenCalled();
  });

  it("queue mode: enqueues as before and never calls GitHub", async () => {
    const s = setup("queue");
    await runDispatchCommand({ all: true, freshMinutes: 30 }, s.deps);
    expect(s.enqueueAll).toHaveBeenCalledWith(30);
    expect(s.logs[0]).toBe("Queued 1 crawl(s); 1 already in flight.");
    await runDispatchCommand({ key: "gh", all: false, freshMinutes: 0 }, s.deps);
    expect(s.enqueueOne).toHaveBeenCalledWith(3);
    expect(s.logs[1]).toBe("Queued run 9 for gh. Watch it on /runs.");
    expect(s.requestGithub).not.toHaveBeenCalled();
  });
});

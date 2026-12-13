import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, jest } from "@jest/globals";
import { APP_CONFIG } from "./config";
import { dispatchGithubCrawl } from "./services/crawl-runner";
import { parseEnv } from "./env";

const workflowPath = resolve(__dirname, "../../..", APP_CONFIG.crawl.workflowFile);
const text = readFileSync(workflowPath, "utf8");
const lines = text.split("\n");

function runBlocks(): string[] {
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]!);
    if (!m) continue;
    const indent = m[1]!.length;
    const body = [m[2]!];
    if (/^[|>]/.test(m[2]!)) {
      body.length = 0;
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j]!;
        if (l.trim() !== "" && l.length - l.trimStart().length <= indent) break;
        body.push(l);
      }
    }
    blocks.push(body.join("\n"));
  }
  return blocks;
}

describe(".github/workflows/crawl.yml", () => {
  it("uses the workflow file name the app dispatches by default", () => {
    expect(APP_CONFIG.crawl.workflowFile.endsWith(`/${parseEnv({}).GITHUB_CRAWL_WORKFLOW}`)).toBe(
      true,
    );
  });

  it("schedules the cron from APP_CONFIG", () => {
    const m = /^\s*- cron:\s*"([^"]+)"\s*$/m.exec(text);
    expect(m?.[1]).toBe(APP_CONFIG.crawl.workflowCron);
    expect(text.match(/- cron:/g)).toHaveLength(1);
  });

  it("accepts the optional source input that dispatchGithubCrawl sends", async () => {
    const fetchMock = jest.fn(async (_url: string, init: { body: string }) => {
      void init;
      return { status: 204 };
    });
    await dispatchGithubCrawl(
      { source: "greenhouse-monzo" },
      {
        env: { GITHUB_DISPATCH_TOKEN: "t", GITHUB_REPOSITORY: "o/r" },
        fetch: fetchMock as never,
      },
    );
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body) as {
      inputs: Record<string, string>;
    };
    const names = Object.keys(body.inputs);
    expect(names).toEqual(["source"]);
    const dispatch = /^ {2}workflow_dispatch:\n {4}inputs:\n((?: {6,}.*\n|\n)+)/m.exec(text);
    expect(dispatch).not.toBeNull();
    for (const name of names) {
      expect(dispatch![1]).toMatch(new RegExp(`^ {6}${name}:\\s*$`, "m"));
    }
    expect(dispatch![1]).toMatch(/required: false/);
  });

  it("serialises crawls without cancelling a running one", () => {
    expect(text).toMatch(/^concurrency:\n {2}group: crawl\n {2}cancel-in-progress: false$/m);
  });

  it("limits permissions, runtime and environment", () => {
    expect(text).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(text).toMatch(/^ {4}timeout-minutes: 30$/m);
    expect(text).toMatch(/^ {4}environment: production$/m);
  });

  it("does not interpolate inputs into any run block", () => {
    const blocks = runBlocks();
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) {
      expect(b).not.toContain("${{");
    }
    expect(text).toMatch(/SOURCE_INPUT: \$\{\{ inputs\.source \}\}/);
  });

  it("passes the direct database URL and the crawl arguments", () => {
    expect(text).toMatch(/DIRECT_DATABASE_URL: \$\{\{ secrets\.DIRECT_DATABASE_URL \}\}/);
    expect(text).toMatch(/crawl_args=\(--all --inline\)/);
    expect(text).toMatch(/crawl_args=\("\$\{source_key\}" --inline\)/);
  });

  it("passes the Apify connector secrets from the production environment", () => {
    for (const name of ["APIFY_TOKEN", "APIFY_ACTOR_ID", "REDIS_URL"]) {
      expect(text).toMatch(new RegExp(`^ {10}${name}: \\$\\{\\{ secrets\\.${name} \\}\\}$`, "m"));
    }
  });

  it("exposes secrets to the crawl step only", () => {
    const secretLines = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.includes("secrets."));
    expect(secretLines.map(({ l }) => l.trim().split(":")[0]).sort()).toEqual(
      [
        "APIFY_ACTOR_ID",
        "APIFY_TOKEN",
        "CRAWLER_USER_AGENT",
        "DIRECT_DATABASE_URL",
        "REDIS_URL",
        "REED_API_KEY",
      ].sort(),
    );
    const crawlStep = lines.findIndex((l) => l.includes("- name: Run crawl"));
    const nextStep = lines.findIndex((l, i) => i > crawlStep && /^ {6}- name:/.test(l));
    for (const { i } of secretLines) {
      expect(i).toBeGreaterThan(crawlStep);
      expect(i).toBeLessThan(nextStep);
    }
    const topLevelEnv = /^ {4}env:\n((?: {6}.*\n)+)/m.exec(text)![1]!;
    expect(topLevelEnv).not.toContain("secrets.");
  });

  it("contains no comments", () => {
    const offending = lines.filter(
      (l) => /^\s*#/.test(l) || /\s#(\s|$)/.test(l.replace(/"[^"]*"|'[^']*'/g, "")),
    );
    expect(offending).toEqual([]);
  });

  it("lets the crawl process receive cancellation signals directly", () => {
    const block = runBlocks().find((b) => b.includes("src/crawl.ts"))!;
    expect(block).toMatch(/^\s*exec node --import tsx src\/crawl\.ts "\$\{crawl_args\[@\]\}"/m);
    expect(block).not.toMatch(/\|\s*tee/);
    expect(block).not.toMatch(/npm run crawl/);
  });

  it("unsets empty optional secrets before the crawl starts", () => {
    const block = runBlocks().find((b) => b.includes("src/crawl.ts"))!;
    const loop = block.indexOf(
      "for optional in REED_API_KEY CRAWLER_USER_AGENT REDIS_URL APIFY_TOKEN APIFY_ACTOR_ID; do",
    );
    expect(loop).toBeGreaterThanOrEqual(0);
    expect(block.indexOf('unset "${optional}"')).toBeGreaterThan(loop);
    expect(block.indexOf('unset "${optional}"')).toBeLessThan(block.indexOf("exec "));
  });

  it("strips error text from FAILED lines in the summary", () => {
    const block = runBlocks().find((b) => b.includes("GITHUB_STEP_SUMMARY"))!;
    const sedExpr = block.match(/sed -E '([^']+)'/)?.[1];
    expect(sedExpr).toBe("s/(: FAILED).*/\\1/");
    const out = execFileSync("sed", ["-E", sedExpr!], {
      input:
        "reed-software: FAILED connect ECONNREFUSED db.example:5432\nlever-octopus: ok, 55 fetched\n",
    }).toString();
    expect(out).toBe("reed-software: FAILED\nlever-octopus: ok, 55 fetched\n");
    expect(block).toContain("No per-source results; see the Run crawl step log.");
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "@jest/globals";

const root = resolve(__dirname, "../../..");
const text = readFileSync(resolve(root, ".github/workflows/deploy.yml"), "utf8");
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

function steps(): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  let current: { name: string; text: string } | null = null;
  for (const line of lines) {
    const m = /^ {6}- name: (.*)$/.exec(line);
    if (m) {
      current = { name: m[1]!, text: "" };
      out.push(current);
    } else if (current) current.text += `${line}\n`;
  }
  return out;
}

describe(".github/workflows/deploy.yml", () => {
  it("gates on a successful CI push on main, or a manual run", () => {
    expect(text).toContain("workflows: [CI]");
    expect(text).toContain("types: [completed]");
    expect(text).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(text).toContain("github.event.workflow_run.event == 'push'");
    expect(text).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(text).toContain("github.event_name == 'workflow_dispatch'");
    expect(text).toContain("deploy: ${{ steps.tip.outputs.deploy }}");
    expect(text).toContain("needs.gate.outputs.deploy == 'true'");
  });

  it("checks the commit is the tip of main before deploying", () => {
    const tip = steps().find((s) => s.name.includes("tip of main"));
    expect(tip).toBeDefined();
    expect(tip!.text).toContain("commits/main");
    expect(tip!.text).toContain('[ "$tip" = "$RUN_SHA" ]');
  });

  it("never cancels a running deploy and keeps permissions minimal", () => {
    expect(text).toMatch(/concurrency:\n\s+group: deploy\n\s+cancel-in-progress: false/);
    expect(text).toMatch(/permissions:\n\s+contents: read/);
    expect(text).toContain("environment: production");
    expect(text).toContain("persist-credentials: false");
  });

  it("builds before it migrates, and migrates before it deploys and smoke tests", () => {
    const order = [
      "Check required secrets",
      'npx --yes "vercel@$VERCEL_CLI_VERSION" pull',
      'npx --yes "vercel@$VERCEL_CLI_VERSION" build',
      "npm run db:deploy",
      "deploy --prebuilt --prod",
      "npm run smoke -- --http-only",
    ].map((needle) => text.indexOf(needle));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("never expands expressions inside run blocks", () => {
    const blocks = runBlocks();
    expect(blocks.length).toBeGreaterThan(5);
    for (const b of blocks) expect(b).not.toContain("${{");
  });

  it("exposes each secret only to the steps that need it", () => {
    const withSecret = (name: string) =>
      steps()
        .filter((s) => s.text.includes(`secrets.${name}`))
        .map((s) => s.name);
    expect(text).not.toMatch(/^ {6}\w+: \$\{\{ secrets\./m);
    expect(withSecret("DIRECT_DATABASE_URL")).toEqual([
      "Check required secrets",
      "Apply database migrations",
    ]);
    for (const name of ["VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"])
      expect(withSecret(name)).toEqual([
        "Check required secrets",
        "Pull Vercel project settings",
        "Build",
        "Deploy to production",
      ]);
  });

  it("pins the Vercel CLI and passes the build id to the build and the smoke test", () => {
    expect(text).toMatch(/VERCEL_CLI_VERSION: \d+\.\d+\.\d+/);
    const all = steps();
    expect(all.find((s) => s.name === "Build")!.text).toContain(
      "UJC_BUILD_SHA: ${{ needs.gate.outputs.sha }}",
    );
    expect(all.find((s) => s.name.startsWith("Smoke test"))!.text).toContain(
      "SMOKE_EXPECT_BUILD: ${{ needs.gate.outputs.sha }}",
    );
  });

  it("disables Git deploys and installs from the repo root in the Vercel config", () => {
    const config = JSON.parse(readFileSync(resolve(root, "apps/web/vercel.json"), "utf8"));
    expect(config.git).toEqual({ deploymentEnabled: false });
    expect(config.installCommand).toBe("cd ../.. && npm ci");
  });
});

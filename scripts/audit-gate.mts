import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decideAudit, isSeverity, parseAllowList, renderAuditSummary } from "./lib/audit";

const root = resolve(import.meta.dirname, "..");
const allowListPath = resolve(root, ".github/audit-allowlist.json");

function loadOutput(file: string | undefined): string {
  if (file) return readFileSync(file, "utf8");
  try {
    return execFileSync("npm", ["audit", "--omit=dev", "--json"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (err) {
    return (err as { stdout?: string }).stdout ?? "";
  }
}

const failOn = process.env.AUDIT_FAIL_ON ?? "high";
if (!isSeverity(failOn)) {
  console.error(
    `AUDIT_FAIL_ON must be one of info, low, moderate, high, critical (got "${failOn}")`,
  );
  process.exit(2);
}

const allow = parseAllowList(JSON.parse(readFileSync(allowListPath, "utf8")));
const decision = decideAudit(loadOutput(process.argv[2]), failOn, allow);

if (decision.status === "error") {
  console.error(decision.message);
  process.exit(2);
}

const summary = renderAuditSummary(decision.report, decision.evaluation, failOn);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);

if (decision.status === "blocked") {
  console.error(
    `${decision.evaluation.blocking.length} blocking advisory(ies) at ${failOn} or above`,
  );
  process.exit(1);
}

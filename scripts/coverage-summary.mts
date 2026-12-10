import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderCoverageSummary, type CoverageSummary } from "./lib/coverage";

const root = resolve(import.meta.dirname, "..");
const targets = [
  { title: "Unit test coverage", file: "coverage/unit/coverage-summary.json" },
  { title: "Integration test coverage", file: "coverage/integration/coverage-summary.json" },
];

const wanted = process.argv.slice(2);
const output: string[] = [];
for (const target of targets) {
  if (wanted.length && !wanted.some((w) => target.file.includes(w))) continue;
  const path = resolve(root, target.file);
  if (!existsSync(path)) {
    console.warn(`Skipping ${target.file}: not found, run the matching coverage script first`);
    continue;
  }
  const summary = JSON.parse(readFileSync(path, "utf8")) as CoverageSummary;
  output.push(renderCoverageSummary(target.title, summary, root));
}

const text = output.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);

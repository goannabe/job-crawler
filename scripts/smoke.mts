import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const httpOnly = argv.includes("--http-only");
const wantHttp = httpOnly || argv.includes("--http") || Boolean(process.env.SMOKE_BASE_URL?.trim());

const modules = [
  "packages/core/src/config.ts",
  "packages/core/src/cron.ts",
  "packages/core/src/schedule.ts",
  "packages/core/src/queue.ts",
  "packages/core/src/throttle.ts",
  "packages/core/src/services/apify-spend.ts",
  "packages/core/src/adapters/apify/index.ts",
  "packages/core/src/env.ts",
  "packages/core/src/pipeline.ts",
  "packages/core/src/inline.ts",
  "packages/core/src/adapters/index.ts",
  "packages/core/src/services/index.ts",
  "packages/core/src/services/crawl-runner.ts",
  "packages/core/src/db/url.ts",
  "apps/worker/src/crawl-commands.ts",
  "packages/core/src/auth/index.ts",
  "packages/core/src/stripe-client.ts",
  "packages/core/src/services/billing-setup.ts",
  "apps/worker/src/startup.ts",
];

let failed = false;
for (const file of httpOnly ? [] : modules) {
  try {
    await import(pathToFileURL(resolve(root, file)).href);
    console.log(`ok   ${file}`);
  } catch (err) {
    failed = true;
    console.error(`FAIL ${file}: ${(err as Error).message}`);
  }
}

if (!httpOnly) {
  const { validateCron } = await import(
    pathToFileURL(resolve(root, "packages/core/src/cron.ts")).href
  );
  if (validateCron("0 6 * * 1,4") !== null || validateCron("0 6 31 4 *") === null) {
    failed = true;
    console.error("FAIL cron validation behaves wrongly under plain Node");
  }
}

if (wantHttp) {
  const { buildChecks, resolveAttempts, resolveBaseUrl, runHttpChecksWithRetry } = await import(
    pathToFileURL(resolve(root, "scripts/lib/smoke.ts")).href
  );
  const baseUrl = resolveBaseUrl(process.env);
  console.log(`HTTP checks against ${baseUrl}`);
  const attempts = resolveAttempts(process.env);
  const results = await runHttpChecksWithRetry(baseUrl, {
    attempts,
    checks: buildChecks(process.env),
    onRetry: (attempt, failing, delayMs) =>
      console.log(
        `attempt ${attempt}/${attempts}: ${failing.map((f) => f.name).join(", ")} not ready, retrying in ${delayMs / 1000}s`,
      ),
  });
  for (const r of results) {
    if (!r.ok) failed = true;
    console[r.ok ? "log" : "error"](`${r.ok ? "ok  " : "FAIL"} ${r.name}: ${r.detail}`);
  }
}

process.exit(failed ? 1 : 0);

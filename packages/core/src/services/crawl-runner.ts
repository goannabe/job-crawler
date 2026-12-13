import { APP_CONFIG } from "../config";
import { getDb } from "../db";
import { env, type Env } from "../env";
import { BadRequestError, ConflictError, ServiceUnavailableError } from "../errors";
import { planManualCrawl, type SkippedProvider } from "./crawl";

export type CrawlRunner = "queue" | "github";

type RunnerEnv = Pick<Env, "CRAWL_RUNNER">;
type DispatchEnv = Pick<
  Env,
  "GITHUB_DISPATCH_TOKEN" | "GITHUB_REPOSITORY" | "GITHUB_CRAWL_WORKFLOW" | "GITHUB_CRAWL_REF"
>;

export function crawlRunner(e: Partial<RunnerEnv> = env()): CrawlRunner {
  return e.CRAWL_RUNNER === "github" ? "github" : "queue";
}

export interface WorkflowSchedule {
  cron: string;
  timezone: string;
  file: string;
}

export function workflowSchedule(): WorkflowSchedule {
  return {
    cron: APP_CONFIG.crawl.workflowCron,
    timezone: APP_CONFIG.crawl.workflowTimezone,
    file: APP_CONFIG.crawl.workflowFile,
  };
}

const REPOSITORY_RE = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;
const SOURCE_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export const GITHUB_REQUESTED_MESSAGE =
  "Crawl requested on GitHub Actions. It should appear on the Runs page within about a minute.";

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number }>;

export interface DispatchDeps {
  env?: Partial<DispatchEnv>;
  fetch?: FetchLike;
}

function describeRejection(status: number): string {
  if (status === 401 || status === 403)
    return `GitHub refused the crawl request (HTTP ${status}). Check that GITHUB_DISPATCH_TOKEN is valid and has Actions read and write access to the repository.`;
  if (status === 404)
    return "GitHub could not find the repository or workflow (HTTP 404). Check GITHUB_REPOSITORY, GITHUB_CRAWL_WORKFLOW and that the token can see the repository.";
  if (status === 422)
    return "GitHub rejected the crawl request (HTTP 422). Check that GITHUB_CRAWL_REF exists and that the workflow accepts workflow_dispatch with the given inputs.";
  return `GitHub could not start the crawl (HTTP ${status}). Try again in a moment.`;
}

export async function dispatchGithubCrawl(
  opts: { source?: string } = {},
  deps: DispatchDeps = {},
): Promise<void> {
  const e = deps.env ?? env();
  const token = e.GITHUB_DISPATCH_TOKEN;
  const repository = e.GITHUB_REPOSITORY;
  if (!token || !repository)
    throw new ServiceUnavailableError(
      "Crawling through GitHub Actions is not configured: set GITHUB_DISPATCH_TOKEN and GITHUB_REPOSITORY on the server.",
      "github_not_configured",
    );
  if (!REPOSITORY_RE.test(repository))
    throw new ServiceUnavailableError(
      "GITHUB_REPOSITORY must look like owner/repo.",
      "github_not_configured",
    );
  if (opts.source !== undefined && !SOURCE_KEY_RE.test(opts.source))
    throw new BadRequestError("Invalid source key.", "invalid_source_key");

  const workflow = encodeURIComponent(e.GITHUB_CRAWL_WORKFLOW ?? "crawl.yml");
  const url = `${APP_CONFIG.crawl.githubApiBase}/repos/${repository}/actions/workflows/${workflow}/dispatches`;
  const doFetch: FetchLike = deps.fetch ?? ((u, init) => fetch(u, init));
  let status: number;
  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "uk-job-crawler",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: e.GITHUB_CRAWL_REF ?? "main",
        inputs: opts.source ? { source: opts.source } : {},
      }),
      signal: AbortSignal.timeout(APP_CONFIG.crawl.githubTimeoutMs),
    });
    status = res.status;
  } catch {
    console.error("github crawl dispatch: request failed before a response arrived");
    throw new ServiceUnavailableError(
      "Could not reach GitHub to start the crawl. Try again in a moment.",
      "github_dispatch_failed",
    );
  }
  if (status !== 204 && status !== 200) {
    console.error(`github crawl dispatch: GitHub answered HTTP ${status}`);
    throw new ServiceUnavailableError(describeRejection(status), "github_dispatch_failed");
  }
}

export async function requestGithubCrawl(
  opts: { source?: string } = {},
  deps: DispatchDeps = {},
): Promise<{ skipped: SkippedProvider[]; message: string }> {
  const skipped = opts.source ? [] : (await planManualCrawl()).skipped;
  const active = await getDb().crawlRun.findFirst({
    where: {
      status: { in: ["queued", "running"] },
      createdAt: { gt: new Date(Date.now() - APP_CONFIG.crawl.staleRunMs) },
      ...(opts.source ? { source: { key: opts.source } } : {}),
    },
    select: { id: true },
  });
  if (active)
    throw new ConflictError(
      `A crawl is already queued or running (run ${active.id}).`,
      "crawl_in_progress",
    );
  await dispatchGithubCrawl(opts, deps);
  return { skipped, message: GITHUB_REQUESTED_MESSAGE };
}

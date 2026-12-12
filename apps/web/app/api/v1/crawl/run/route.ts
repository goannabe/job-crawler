import { env } from "@ujc/core/env";
import { crawlRunner, requestGithubCrawl, startManualCrawl } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "write", admin: true }, async () => {
  if (crawlRunner(env()) === "github") {
    const { skipped, message } = await requestGithubCrawl();
    return Response.json(
      { runner: "github", runIds: [], runs: [], skipped, message },
      { status: 202 },
    );
  }
  const { runs, skipped } = await startManualCrawl();
  return Response.json(
    {
      runner: "queue",
      runIds: runs.map((r) => r.runId),
      runs,
      skipped,
      message: `Queued ${runs.length} crawl(s). Watch them on the Runs page.`,
    },
    { status: 202 },
  );
});

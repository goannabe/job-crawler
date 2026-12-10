import { startManualCrawl } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "write", admin: true }, async () => {
  const { runs, skipped } = await startManualCrawl();
  return Response.json({ runIds: runs.map((r) => r.runId), runs, skipped }, { status: 202 });
});

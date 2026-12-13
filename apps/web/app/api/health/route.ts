import { getDb } from "@ujc/core/db";
import { checkHealth, type HealthResult } from "@ujc/core/services";

export const dynamic = "force-dynamic";

export async function GET() {
  let result: HealthResult;
  try {
    result = await checkHealth(getDb(), process.env.UJC_EXPECTED_MIGRATION);
  } catch (err) {
    console.error("health check failed:", (err as Error).message);
    result = { ok: false, reason: "database_unavailable" };
  }
  const build = process.env.UJC_BUILD_SHA || undefined;
  if (result.ok) return Response.json({ status: "ok", ...(build && { build }) });
  return Response.json({ status: "error", reason: result.reason }, { status: 503 });
}

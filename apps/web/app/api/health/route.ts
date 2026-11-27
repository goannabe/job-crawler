import { getSql } from "@ujc/core/db";

export const dynamic = "force-dynamic";

/** Liveness/readiness endpoint — Kubernetes probes will hit this in Phase 4. */
export async function GET() {
  try {
    await getSql()`SELECT 1`;
    return Response.json({ status: "ok" });
  } catch (err) {
    return Response.json({ status: "error", error: (err as Error).message }, { status: 503 });
  }
}

import { getDb } from "@ujc/core/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDb().$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" });
  } catch (err) {
    console.error("health check failed:", (err as Error).message);
    return Response.json({ status: "error" }, { status: 503 });
  }
}

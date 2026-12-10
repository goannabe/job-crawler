import { getDb } from "@ujc/core/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDb().$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" });
  } catch (err) {
    return Response.json({ status: "error", error: (err as Error).message }, { status: 503 });
  }
}

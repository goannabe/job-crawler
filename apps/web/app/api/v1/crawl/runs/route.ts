import { listRuns } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseQuery } from "@/lib/api/http";
import { runsQuerySchema } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", admin: true }, async (req) => {
  const query = parseQuery(req, runsQuerySchema);
  return Response.json(await listRuns(query));
});

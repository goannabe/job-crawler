import { scopeFor, searchJobs } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseQuery } from "@/lib/api/http";
import { jobsQuerySchema } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", viewer: true }, async (req, _ctx, user) => {
  const query = parseQuery(req, jobsQuerySchema);
  return Response.json(await searchJobs(query, scopeFor(user?.role)));
});

import { getJob, scopeFor } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { errorResponse, parseId } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export const GET = apiRoute(
  { limit: "read", viewer: true },
  async (_req, ctx: { params: Promise<{ clusterId: string }> }, user) => {
    const clusterId = parseId((await ctx.params).clusterId, "clusterId");
    const job = await getJob(clusterId, scopeFor(user?.role));
    if (!job) return errorResponse(404, "not_found", `No job with clusterId ${clusterId}`);
    return Response.json(job);
  },
);

import { listSavedJobs, saveJob, savedJobCreateSchema } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody, parseQuery } from "@/lib/api/http";
import { savedJobsQuerySchema } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", user: true }, async (req, _ctx, user) => {
  const query = parseQuery(req, savedJobsQuerySchema);
  return Response.json(await listSavedJobs(user!.id, query));
});

export const POST = apiRoute({ limit: "userWrite", user: true }, async (req, _ctx, user) => {
  const input = await parseJsonBody(req, savedJobCreateSchema);
  const { job, created } = await saveJob(user!.id, input);
  return Response.json(job, { status: created ? 201 : 200 });
});

import { deleteSavedJob, savedJobPatchSchema, scopeFor, updateSavedJob } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseId, parseJsonBody } from "@/lib/api/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = apiRoute({ limit: "userWrite", user: true }, async (req, ctx: Ctx, user) => {
  const id = parseId((await ctx.params).id);
  const patch = await parseJsonBody(req, savedJobPatchSchema);
  return Response.json(await updateSavedJob(user!.id, id, patch, scopeFor(user!.role)));
});

export const DELETE = apiRoute({ limit: "userWrite", user: true }, async (_req, ctx: Ctx, user) => {
  const id = parseId((await ctx.params).id);
  await deleteSavedJob(user!.id, id);
  return new Response(null, { status: 204 });
});

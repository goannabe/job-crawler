import { createManualSavedJob, savedJobManualSchema } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "userWrite", user: true }, async (req, _ctx, user) => {
  const input = await parseJsonBody(req, savedJobManualSchema);
  return Response.json(await createManualSavedJob(user!.id, input), { status: 201 });
});

import { createPortalSession } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "userWrite", user: true }, async (_req, _ctx, user) => {
  return Response.json(await createPortalSession(user!.id));
});

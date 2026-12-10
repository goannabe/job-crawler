import { billingCheckoutSchema, createCheckoutSession } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "userWrite", user: true }, async (req, _ctx, user) => {
  const { mode } = await parseJsonBody(req, billingCheckoutSchema);
  return Response.json(await createCheckoutSession(user!.id, mode));
});

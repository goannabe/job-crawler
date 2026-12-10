import { getBillingOverview } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseQuery } from "@/lib/api/http";
import { billingQuerySchema } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", user: true }, async (req, _ctx, user) => {
  const { checkout_session } = parseQuery(req, billingQuerySchema);
  return Response.json(await getBillingOverview(user!.id, checkout_session));
});

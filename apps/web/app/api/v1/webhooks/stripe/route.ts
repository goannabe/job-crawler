import { handleStripeWebhook } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { ApiError, readTextLimited } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

export const POST = apiRoute({ limit: "webhook", csrf: false }, async (req) => {
  const signature = req.headers.get("stripe-signature");
  if (!signature) throw new ApiError(400, "missing_signature", "Missing Stripe-Signature header");
  const rawBody = await readTextLimited(req, MAX_BODY_BYTES);
  const outcome = await handleStripeWebhook(rawBody, signature);
  return Response.json({ received: true, duplicate: outcome === "duplicate" });
});

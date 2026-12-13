import { getStats, scopeFor } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", viewer: true }, async (_req, _ctx, user) =>
  Response.json(await getStats(scopeFor(user?.role))),
);

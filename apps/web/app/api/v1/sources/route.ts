import { listSources } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", admin: true }, async () =>
  Response.json({ data: await listSources() }),
);

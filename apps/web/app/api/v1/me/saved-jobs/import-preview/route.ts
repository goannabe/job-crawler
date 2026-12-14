import { previewJobFromUrl } from "@ujc/core/services";
import { apiRoute, enforceUserLimit } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";
import { importPreviewBodySchema } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ limit: "userWrite", user: true }, async (req, _ctx, user) => {
  const { url } = await parseJsonBody(req, importPreviewBodySchema);
  await enforceUserLimit(
    req,
    "importPreview",
    user!.id,
    "Too many link imports. You can import 20 links an hour, so try again later or enter the details by hand.",
  );
  return Response.json(await previewJobFromUrl(url));
});

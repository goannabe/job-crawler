import {
  setSourceVisibility,
  sourceKeySchema,
  sourceVisibilityPatchSchema,
} from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { ApiError, parseJsonBody } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export const PATCH = apiRoute(
  { limit: "write", admin: true },
  async (req, ctx: { params: Promise<{ key: string }> }) => {
    const parsed = sourceKeySchema.safeParse((await ctx.params).key);
    if (!parsed.success) throw new ApiError(400, "invalid_input", "key is not a valid source key");
    const patch = await parseJsonBody(req, sourceVisibilityPatchSchema);
    return Response.json(await setSourceVisibility(parsed.data, patch.publicVisible));
  },
);

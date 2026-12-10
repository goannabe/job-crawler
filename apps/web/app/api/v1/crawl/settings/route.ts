import { getCrawlSettings, getUsage, updateCrawlSettings } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";
import { crawlSettingsPatchSchema, fixedSettings } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", admin: true }, async () => {
  const settings = await getCrawlSettings();
  return Response.json({ ...settings, usage: await getUsage(settings), fixed: fixedSettings() });
});

export const PATCH = apiRoute({ limit: "write", admin: true }, async (req) => {
  const patch = await parseJsonBody(req, crawlSettingsPatchSchema);
  const updated = await updateCrawlSettings(patch);
  return Response.json({ ...updated, usage: await getUsage(updated), fixed: fixedSettings() });
});

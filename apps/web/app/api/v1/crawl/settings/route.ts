import { apifyStatus } from "@ujc/core/adapters";
import { env } from "@ujc/core/env";
import { BadRequestError } from "@ujc/core/errors";
import { getApifySpend, getCrawlSettings, getUsage, updateCrawlSettings } from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";
import { crawlSettingsPatchSchema, fixedSettings } from "@/lib/api/schemas";

export const dynamic = "force-dynamic";

async function apifyView() {
  return {
    apifySpend: await getApifySpend(),
    apifyConfigured: apifyStatus(env()).configured,
  };
}

export const GET = apiRoute({ limit: "read", admin: true }, async () => {
  const settings = await getCrawlSettings();
  return Response.json({
    ...settings,
    usage: await getUsage(settings),
    ...(await apifyView()),
    fixed: fixedSettings(),
  });
});

export const PATCH = apiRoute({ limit: "write", admin: true }, async (req) => {
  const patch = await parseJsonBody(req, crawlSettingsPatchSchema);
  if (patch.providers?.apify === true && !apifyStatus(env()).configured) {
    const current = await getCrawlSettings();
    if (!current.providers.apify)
      throw new BadRequestError(
        "Apify is not configured: set APIFY_TOKEN and APIFY_ACTOR_ID (the actor needs a profile) before switching it on.",
        "apify_not_configured",
      );
  }
  const updated = await updateCrawlSettings(patch);
  return Response.json({
    ...updated,
    usage: await getUsage(updated),
    ...(await apifyView()),
    fixed: fixedSettings(),
  });
});

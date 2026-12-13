import { env } from "@ujc/core/env";
import { BadRequestError } from "@ujc/core/errors";
import {
  crawlRunner,
  getApifySpend,
  getCrawlSettings,
  getUsage,
  updateCrawlSettings,
  workflowSchedule,
} from "@ujc/core/services";
import { apiRoute } from "@/lib/api/handler";
import { parseJsonBody } from "@/lib/api/http";
import { crawlSettingsPatchSchema, fixedSettings } from "@/lib/api/schemas";
import { apifyConfigured } from "@/lib/source-env";

export const dynamic = "force-dynamic";

async function readOnlyView() {
  const runner = crawlRunner(env());
  return {
    crawlRunner: runner,
    workflowSchedule: runner === "github" ? workflowSchedule() : null,
    apifySpend: await getApifySpend(),
    apifyConfigured: apifyConfigured(env(), runner),
  };
}

export const GET = apiRoute({ limit: "read", admin: true }, async () => {
  const settings = await getCrawlSettings();
  return Response.json({
    ...settings,
    usage: await getUsage(settings),
    ...(await readOnlyView()),
    fixed: fixedSettings(),
  });
});

export const PATCH = apiRoute({ limit: "write", admin: true }, async (req) => {
  const patch = await parseJsonBody(req, crawlSettingsPatchSchema);
  if (patch.schedule && crawlRunner(env()) === "github")
    throw new BadRequestError(
      `The schedule is set in ${workflowSchedule().file} and cannot be changed here. Edit that file and deploy.`,
      "schedule_managed_by_workflow",
    );
  if (patch.providers?.apify === true && !apifyConfigured(env(), crawlRunner(env()))) {
    const current = await getCrawlSettings();
    if (!current.providers.apify)
      throw new BadRequestError(
        "Apify is not configured: set APIFY_TOKEN and APIFY_ACTOR_ID (and APIFY_PROFILE, if set, must name a known profile) before switching it on.",
        "apify_not_configured",
      );
  }
  const updated = await updateCrawlSettings(patch);
  return Response.json({
    ...updated,
    usage: await getUsage(updated),
    ...(await readOnlyView()),
    fixed: fixedSettings(),
  });
});

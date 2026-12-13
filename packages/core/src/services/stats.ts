import { getDb } from "../db";
import { enabledProviderTypes, getCrawlSettings } from "./crawl-settings";
import { PUBLIC_SCOPE, seesHidden, visibleSourceWhere, type ViewerScope } from "./visibility";

export interface Stats {
  jobs: number;
  clusters: number;
  duplicates: number;
  sources: number;
}

export async function getStats(scope: ViewerScope = PUBLIC_SCOPE): Promise<Stats> {
  const db = getDb();
  const types = enabledProviderTypes(await getCrawlSettings());
  const visible = visibleSourceWhere(scope);
  const [jobs, clusters, sources] = await Promise.all([
    db.job.count({ where: seesHidden(scope) ? {} : { source: visible } }),
    db.jobCluster.count({
      where: seesHidden(scope) ? {} : { jobs: { some: { source: visible } } },
    }),
    db.source.count({ where: { type: { in: types }, ...visible } }),
  ]);
  return { jobs, clusters, duplicates: jobs - clusters, sources };
}

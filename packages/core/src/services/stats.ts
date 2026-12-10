import { getDb } from "../db";
import { enabledProviderTypes, getCrawlSettings } from "./crawl-settings";

export interface Stats {
  jobs: number;
  clusters: number;
  duplicates: number;
  sources: number;
}

export async function getStats(): Promise<Stats> {
  const db = getDb();
  const types = enabledProviderTypes(await getCrawlSettings());
  const [jobs, clusters, sources] = await Promise.all([
    db.job.count(),
    db.jobCluster.count(),
    db.source.count({ where: { type: { in: types } } }),
  ]);
  return { jobs, clusters, duplicates: jobs - clusters, sources };
}

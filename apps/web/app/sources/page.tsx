import { adapters } from "@ujc/core/adapters";
import { env } from "@ujc/core/env";
import { crawlRunner, listSources } from "@ujc/core/services";
import { CrawlSettingsForm } from "@/components/crawl-settings-form";
import { SourceVisibilityToggle } from "@/components/source-visibility-toggle";
import { Badge, EmptyState, PageHeader, SourceBadge, StatusBadge } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { sourceEnvStatus } from "@/lib/source-env";
import { requireAdminPage } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  await requireAdminPage("/sources");
  const list = await listSources();
  const e = env();
  const runner = crawlRunner(e);
  const envStatus = (type: keyof typeof adapters) =>
    sourceEnvStatus(adapters[type]?.requiredEnv ?? [], e, runner);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Crawl settings"
        description="One shared search filter, a per-run limit, a schedule and provider switches, plus which sources the public site shows. Changes go through the REST API."
      />

      <CrawlSettingsForm />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Sources</h2>
        {list.length === 0 ? (
          <EmptyState title="No sources configured">
            Run <code className="rounded bg-gray-100 px-1">npm run db:seed</code> to add the
            defaults.
          </EmptyState>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Public site</th>
                  <th className="px-4 py-3 font-medium">Jobs</th>
                  <th className="px-4 py-3 font-medium">Last crawl</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((s) => {
                  const { missing, remote } = envStatus(s.type);
                  return (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <SourceBadge type={s.type} />
                          <span className="font-medium text-gray-900">{s.name}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <code className="text-xs text-gray-500">{s.key}</code>
                          {remote && (
                            <Badge tone="gray" title="Crawls run on GitHub Actions">
                              key set in GitHub Actions
                            </Badge>
                          )}
                          {!s.publicVisible && (
                            <Badge tone="amber" title="Only admins see postings from this source">
                              hidden from public
                            </Badge>
                          )}
                          {missing.length > 0 && (
                            <Badge tone="amber" title="Add to .env and restart">
                              needs {missing.join(", ")}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <SourceVisibilityToggle sourceKey={s.key} initial={s.publicVisible} />
                      </td>
                      <td className="px-4 py-3 tabular-nums">{s.jobCount.toLocaleString()}</td>
                      <td className="px-4 py-3 text-gray-600">{timeAgo(s.lastCrawledAt)}</td>
                      <td className="max-w-56 px-4 py-3">
                        <StatusBadge status={s.lastRunStatus} title={s.lastRunError ?? undefined} />
                        {s.lastRunError && (
                          <p className="mt-1 truncate text-xs text-red-600" title={s.lastRunError}>
                            {s.lastRunError}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

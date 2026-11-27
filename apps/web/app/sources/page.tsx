import { adapterCatalog, getAdapter } from "@ujc/core/adapters";
import { env } from "@ujc/core/env";
import { listSources } from "@ujc/core/queries";
import { crawlAll, crawlSource, deleteSource, toggleSource } from "@/app/actions";
import { AddSourceForm } from "@/components/add-source-form";
import { SubmitButton } from "@/components/client";
import { Badge, EmptyState, PageHeader, SourceBadge, StatusBadge } from "@/components/ui";
import { timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const list = await listSources();
  const e = env();
  const missingEnv = (type: Parameters<typeof getAdapter>[0]) =>
    getAdapter(type).requiredEnv.filter((k) => !e[k]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Sources"
        description="Where jobs come from. Crawls run automatically on a schedule, or trigger one now."
        actions={
          <form action={crawlAll}>
            <SubmitButton className="btn btn-primary" pendingLabel="Queuing…">
              Crawl all enabled
            </SubmitButton>
          </form>
        }
      />

      {list.length === 0 ? (
        <EmptyState title="No sources configured">
          Run <code className="rounded bg-gray-100 px-1">npm run db:seed</code> to add the defaults,
          or add one below.
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Jobs</th>
                <th className="px-4 py-3 font-medium">Last crawl</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((s) => {
                const missing = missingEnv(s.type);
                return (
                  <tr key={s.id} className={s.enabled ? "" : "opacity-60"}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <SourceBadge type={s.type} />
                        <span className="font-medium text-gray-900">{s.name}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <code className="text-xs text-gray-500">{s.key}</code>
                        {missing.length > 0 && (
                          <Badge tone="amber" title="Add to .env and restart">
                            needs {missing.join(", ")}
                          </Badge>
                        )}
                      </div>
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
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <form action={crawlSource}>
                          <input type="hidden" name="sourceId" value={s.id} />
                          <SubmitButton pendingLabel="Queuing…">Crawl now</SubmitButton>
                        </form>
                        <form action={toggleSource}>
                          <input type="hidden" name="sourceId" value={s.id} />
                          <input type="hidden" name="enabled" value={String(!s.enabled)} />
                          <SubmitButton>{s.enabled ? "Disable" : "Enable"}</SubmitButton>
                        </form>
                        <details className="relative">
                          <summary
                            className="btn btn-secondary cursor-pointer list-none px-2.5"
                            aria-label="More"
                          >
                            ⋯
                          </summary>
                          <div className="absolute right-0 z-10 mt-1 w-64 rounded-lg border border-gray-200 bg-white p-3 text-xs shadow-lg">
                            <p className="font-medium text-gray-700">Config</p>
                            <pre className="mt-1 max-h-40 overflow-auto rounded bg-gray-50 p-2 text-gray-700">
                              {JSON.stringify(s.config, null, 2)}
                            </pre>
                            <form action={deleteSource} className="mt-3">
                              <input type="hidden" name="sourceId" value={s.id} />
                              <SubmitButton className="btn w-full border border-red-200 bg-red-50 text-red-700 hover:bg-red-100">
                                Delete source and its jobs
                              </SubmitButton>
                            </form>
                          </div>
                        </details>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AddSourceForm catalog={adapterCatalog()} />
    </div>
  );
}

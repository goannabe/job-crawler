import { listRuns } from "@ujc/core/services";
import { AutoRefresh } from "@/components/client";
import { EmptyState, PageHeader, SourceBadge, StatusBadge } from "@/components/ui";
import { duration, timeAgo } from "@/lib/format";
import { requireAdminPage } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  await requireAdminPage("/runs");
  const { data: runs } = await listRuns({ pageSize: 50 });
  const active = runs.some(
    (r) =>
      r.status === "queued" ||
      r.status === "running" ||
      (r.status === "succeeded" && r.processed + r.skipped < r.newOrChanged),
  );

  return (
    <div>
      <PageHeader
        title="Crawl runs"
        description={
          <>
            <strong>Fetched</strong> = records returned by the source · <strong>New/changed</strong>{" "}
            = payloads that differ from last time · <strong>Processed</strong> = normalised into
            jobs · <strong>Skipped</strong> = filtered out (e.g. not in the UK)
          </>
        }
        actions={<AutoRefresh active={active} />}
      />

      {runs.length === 0 ? (
        <EmptyState title="No crawls yet">
          Trigger one from the Crawl settings page. Make sure the worker is running (
          <code>npm run dev</code>).
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Fetched</th>
                <th className="px-4 py-3 text-right font-medium">New/changed</th>
                <th className="px-4 py-3 text-right font-medium">Processed</th>
                <th className="px-4 py-3 text-right font-medium">Skipped</th>
                <th className="px-4 py-3 font-medium">Started</th>
                <th className="px-4 py-3 font-medium">Took</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {runs.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-3 text-gray-500 tabular-nums">{r.id}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <SourceBadge type={r.sourceType} />
                      <span className="text-gray-900">{r.sourceName}</span>
                    </div>
                    <span className="text-xs text-gray-400">{r.trigger}</span>
                  </td>
                  <td className="max-w-72 px-4 py-3">
                    <StatusBadge status={r.status} />
                    {r.limitReached && (
                      <p className="mt-1 text-xs text-amber-700">Stopped at daily limit</p>
                    )}
                    {r.note && <p className="mt-1 text-xs break-words text-amber-700">{r.note}</p>}
                    {r.error && <p className="mt-1 text-xs break-words text-red-600">{r.error}</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.fetched}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.newOrChanged}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.processed}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-500">{r.skipped}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                    {timeAgo(r.startedAt ?? r.createdAt)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                    {r.status === "queued" ? "—" : duration(r.startedAt, r.finishedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

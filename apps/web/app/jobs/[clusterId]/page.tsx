import Link from "next/link";
import { notFound } from "next/navigation";
import { getCluster } from "@ujc/core/queries";
import { Badge, SourceBadge } from "@/components/ui";
import { EMPLOYMENT_LABEL, formatSalary, REMOTE_LABEL, timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ clusterId: string }> }) {
  const { clusterId } = await params;
  if (!/^\d+$/.test(clusterId)) notFound();
  const cluster = await getCluster(Number(clusterId));
  if (!cluster || cluster.jobs.length === 0) notFound();

  const [main] = cluster.jobs;
  const job = main!;
  const salary = formatSalary(job.salaryMin, job.salaryMax, job.salaryPeriod, job.salaryCurrency);
  const place =
    [job.city, job.region && job.region !== job.city ? job.region : null]
      .filter(Boolean)
      .join(", ") || job.locationRaw;

  return (
    <div className="space-y-6">
      <Link href="/" className="text-sm text-gray-600 hover:text-gray-900">
        ← Back to jobs
      </Link>

      <div className="card p-6">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{job.title}</h1>
        <p className="mt-1 text-gray-700">
          {job.company}
          {place && <span className="text-gray-500"> · {place}</span>}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {salary && <Badge tone="green">{salary}</Badge>}
          {REMOTE_LABEL[job.remote] && <Badge>{REMOTE_LABEL[job.remote]}</Badge>}
          {EMPLOYMENT_LABEL[job.employmentType] && (
            <Badge>{EMPLOYMENT_LABEL[job.employmentType]}</Badge>
          )}
          {job.category && <Badge>{job.category}</Badge>}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Posted {timeAgo(job.postedAt)} · last seen {timeAgo(job.lastSeenAt)}
        </p>
      </div>

      <section className="card p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
          Where to apply ({cluster.jobs.length} listing{cluster.jobs.length === 1 ? "" : "s"})
        </h2>
        <ul className="mt-3 divide-y divide-gray-100">
          {cluster.jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <SourceBadge type={j.sourceType} />
                  <span className="text-sm font-medium text-gray-900">{j.sourceName}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-gray-500">
                  “{j.title}” · {j.locationRaw ?? "location n/a"}
                </p>
              </div>
              <a href={j.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                View original ↗
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-gray-400">
          Matched by dedupe key: <code>{cluster.dedupeKey}</code>
        </p>
      </section>

      {job.description && (
        <section className="card p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
            Description
          </h2>
          <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-gray-800">
            {job.description}
          </div>
          <p className="mt-4 text-xs text-gray-400">
            Description may be a summary provided by the source. See the original listing for full
            details.
          </p>
        </section>
      )}
    </div>
  );
}

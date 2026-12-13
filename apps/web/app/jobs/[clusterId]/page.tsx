import Link from "next/link";
import { notFound } from "next/navigation";
import { getJob, scopeFor } from "@ujc/core/services";
import { ListingGroups } from "@/components/listing-groups";
import { SaveButton } from "@/components/save-button";
import { Badge } from "@/components/ui";
import { EMPLOYMENT_LABEL, formatSalary, REMOTE_LABEL, timeAgo } from "@/lib/format";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ clusterId: string }> }) {
  const { clusterId } = await params;
  if (!/^\d+$/.test(clusterId)) notFound();
  const user = await currentUser();
  const cluster = await getJob(Number(clusterId), scopeFor(user?.role));
  if (!cluster) notFound();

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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{job.title}</h1>
          <SaveButton clusterId={cluster.clusterId} title={job.title} />
        </div>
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

      <div className="card p-6">
        <ListingGroups listings={cluster.jobs} />
        <p className="mt-4 text-xs text-gray-400">
          Matched by dedupe key: <code>{cluster.dedupeKey}</code>
        </p>
      </div>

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

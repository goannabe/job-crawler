import Link from "next/link";
import { listSavedJobs, scopeFor } from "@ujc/core/services";
import { SAVED_JOB_STATUSES, type SavedJobStatus } from "@ujc/core/types";
import { Pagination } from "@/components/pagination";
import { SavedJobRow, STATUS_LABEL } from "@/components/saved-job-row";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUserPage } from "@/lib/session";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export default async function SavedJobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const user = await requireUserPage("/account/saved");
  const statusRaw = one(sp.status);
  const status = (SAVED_JOB_STATUSES as readonly string[]).includes(statusRaw ?? "")
    ? (statusRaw as SavedJobStatus)
    : undefined;
  const pageRaw = one(sp.page);
  const page = pageRaw && /^\d+$/.test(pageRaw) ? Number(pageRaw) : 1;
  const result = await listSavedJobs(user.id, { status, page, pageSize: 20 }, scopeFor(user.role));
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));

  const tab = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-inverse text-on-inverse" : "text-soft hover:bg-surface-sunken"}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saved jobs"
        description="Track where each application stands. Everything here is private to your account."
      />
      <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
        <Link
          href="/account/saved"
          className={tab(!status)}
          aria-current={!status ? "page" : undefined}
        >
          All
        </Link>
        {SAVED_JOB_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/account/saved?status=${s}`}
            className={tab(status === s)}
            aria-current={status === s ? "page" : undefined}
          >
            {STATUS_LABEL[s]}
          </Link>
        ))}
      </nav>

      {result.data.length === 0 ? (
        <EmptyState
          title={
            status ? `Nothing marked ${STATUS_LABEL[status].toLowerCase()}` : "No saved jobs yet"
          }
        >
          <Link href="/" className="font-medium text-brand-link underline">
            Browse jobs
          </Link>{" "}
          and press Save on the ones you like.
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-3">
            {result.data.map((job) => (
              <SavedJobRow key={job.id} job={{ ...job, createdAt: job.createdAt.toISOString() }} />
            ))}
          </ul>
          <Pagination current={result.page} total={pages} params={sp} pathname="/account/saved" />
        </>
      )}
    </div>
  );
}

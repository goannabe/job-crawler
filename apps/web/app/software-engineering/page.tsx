import type { Metadata } from "next";
import { scopeFor } from "@ujc/core/services";
import { JobSearchView } from "@/components/job-search-view";
import type { Params } from "@/lib/job-list-url";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Software engineering jobs | UK Job Crawler" };

export default async function SoftwareEngineeringPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const sp = await searchParams;
  const user = await currentUser();
  const scope = scopeFor(user?.role);
  return (
    <JobSearchView
      sp={sp}
      scope={scope}
      pathname="/software-engineering"
      fixedCategory="software_engineering"
      title="Software engineering jobs"
      intro="Software, backend, frontend, mobile, DevOps, data and ML engineering, QA, security engineering and engineering leadership, from every source."
    />
  );
}

import { scopeFor } from "@ujc/core/services";
import { JobSearchView } from "@/components/job-search-view";
import type { Params } from "@/lib/job-list-url";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function JobsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const user = await currentUser();
  const scope = scopeFor(user?.role);
  return <JobSearchView sp={sp} scope={scope} pathname="/" title="Jobs in the UK" />;
}

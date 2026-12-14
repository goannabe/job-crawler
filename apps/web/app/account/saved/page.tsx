import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/session";
import { legacySavedRedirect } from "@/lib/tracker-board";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export default async function SavedJobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await requireUserPage(legacySavedRedirect(sp));
  redirect(legacySavedRedirect(sp));
}

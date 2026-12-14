import Link from "next/link";
import { listBoardSavedJobs, scopeFor } from "@ujc/core/services";
import { SavedListView } from "@/components/saved-list-view";
import { TrackerBoard } from "@/components/tracker-board";
import { PageHeader } from "@/components/ui";
import { requireUserPage } from "@/lib/session";
import { resolveView, trackerReturnTo } from "@/lib/tracker-board";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export default async function TrackerPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const view = resolveView(sp.view);
  const user = await requireUserPage(trackerReturnTo(sp));

  const toggle = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-inverse text-on-inverse" : "text-soft hover:bg-surface-sunken"}`;

  const board = view === "board" ? await listBoardSavedJobs(user.id, scopeFor(user.role)) : null;

  const wide =
    view === "board"
      ? "ml-[calc(50%_-_min(50vw_-_1rem,40rem))] w-[min(calc(100vw_-_2rem),80rem)]"
      : "";

  return (
    <div className={`space-y-6 ${wide}`}>
      <PageHeader
        title="Tracker"
        description="Follow each application from saved to offer. Everything here is private to your account."
        actions={
          <nav aria-label="View" className="flex gap-1">
            <Link
              href="/tracker"
              className={toggle(view === "board")}
              aria-current={view === "board" ? "page" : undefined}
            >
              Board
            </Link>
            <Link
              href="/tracker?view=list"
              className={toggle(view === "list")}
              aria-current={view === "list" ? "page" : undefined}
            >
              List
            </Link>
          </nav>
        }
      />
      {board ? (
        <TrackerBoard
          initialJobs={board.data.map((j) => ({
            ...j,
            createdAt: j.createdAt.toISOString(),
            updatedAt: j.updatedAt.toISOString(),
          }))}
          total={board.total}
          capped={board.capped}
          nowIso={new Date().toISOString()}
        />
      ) : (
        <SavedListView user={user} sp={sp} />
      )}
    </div>
  );
}

"use client";

import { useSavedJobs } from "@/components/saved-jobs-context";

export function SaveButton({ clusterId, title }: { clusterId: number; title: string }) {
  const { signedIn, isSaved, pending, toggle } = useSavedJobs();
  const saved = signedIn && isSaved(clusterId);
  return (
    <button
      type="button"
      onClick={() => toggle(clusterId)}
      disabled={pending(clusterId)}
      aria-pressed={saved}
      aria-label={
        saved
          ? `Remove ${title} from saved jobs`
          : signedIn
            ? `Save ${title}`
            : `Sign in to save ${title}`
      }
      className={`btn relative z-10 px-3 py-1 text-xs ${saved ? "btn-primary" : "btn-secondary"}`}
    >
      {saved ? "Saved" : "Save"}
    </button>
  );
}

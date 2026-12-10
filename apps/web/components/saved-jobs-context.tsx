"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { apiFetch } from "@/lib/api-client";

export interface SavedEntry {
  id: number;
  clusterId: number;
}

interface SavedJobsValue {
  signedIn: boolean;
  isSaved: (clusterId: number) => boolean;
  pending: (clusterId: number) => boolean;
  toggle: (clusterId: number) => Promise<void>;
  notice: string | null;
}

const Ctx = createContext<SavedJobsValue>({
  signedIn: false,
  isSaved: () => false,
  pending: () => false,
  toggle: async () => {},
  notice: null,
});

export function useSavedJobs() {
  return useContext(Ctx);
}

export function SavedJobsProvider({
  signedIn,
  initial,
  children,
}: {
  signedIn: boolean;
  initial: SavedEntry[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => new Map(initial.map((e) => [e.clusterId, e.id])));
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = useCallback(
    async (clusterId: number) => {
      if (!signedIn) {
        const here = window.location.pathname + window.location.search;
        router.push(`/sign-in?returnTo=${encodeURIComponent(here)}`);
        return;
      }
      setNotice(null);
      setBusy((b) => new Set(b).add(clusterId));
      const existing = saved.get(clusterId);
      const res =
        existing === undefined
          ? await apiFetch<{ id: number }>("/api/v1/me/saved-jobs", {
              method: "POST",
              body: { clusterId },
            })
          : await apiFetch<null>(`/api/v1/me/saved-jobs/${existing}`, { method: "DELETE" });
      setBusy((b) => {
        const next = new Set(b);
        next.delete(clusterId);
        return next;
      });
      if (!res.ok) {
        if (res.error.status === 404 && existing !== undefined)
          setSaved((m) => {
            const next = new Map(m);
            next.delete(clusterId);
            return next;
          });
        setNotice(
          res.error.status === 401
            ? "Your session has expired. Sign in again to save jobs."
            : res.error.message,
        );
        return;
      }
      setSaved((m) => {
        const next = new Map(m);
        if (existing === undefined) next.set(clusterId, (res.body as { id: number }).id);
        else next.delete(clusterId);
        return next;
      });
      setNotice(existing === undefined ? "Job saved." : "Removed from saved jobs.");
    },
    [saved, signedIn, router],
  );

  const value = useMemo<SavedJobsValue>(
    () => ({
      signedIn,
      isSaved: (id) => saved.has(id),
      pending: (id) => busy.has(id),
      toggle,
      notice,
    }),
    [signedIn, saved, busy, toggle, notice],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>
    </Ctx.Provider>
  );
}

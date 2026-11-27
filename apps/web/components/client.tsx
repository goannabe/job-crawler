"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function NavLinks() {
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Jobs" },
    { href: "/sources", label: "Sources" },
    { href: "/runs", label: "Crawl runs" },
  ];
  return (
    <nav className="flex gap-1">
      {links.map((l) => {
        const active =
          l.href === "/"
            ? pathname === "/" || pathname.startsWith("/jobs")
            : pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${active ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Submit button that shows a pending label while its form's server action runs. */
export function SubmitButton({
  children,
  pendingLabel,
  className = "btn btn-secondary",
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}

/** Re-fetches server data on an interval while `active` (e.g. while crawls are running). */
export function AutoRefresh({
  active,
  intervalMs = 3000,
}: {
  active: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs, router]);
  return active ? <span className="text-xs text-gray-500">Auto-refreshing…</span> : null;
}

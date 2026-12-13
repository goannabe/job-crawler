"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

export function NavLinks({ admin }: { admin: boolean }) {
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Jobs" },
    { href: "/software-engineering", label: "Software engineering" },
    ...(admin
      ? [
          { href: "/sources", label: "Crawl settings" },
          { href: "/runs", label: "Crawl runs" },
        ]
      : []),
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

"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { clearJobDetailCache } from "@/lib/job-detail-cache";

export interface MenuUser {
  name: string;
  email: string;
  image: string | null;
  role: "user" | "admin";
  supporter: boolean;
}

function initials(name: string, email: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1
      ? parts[0]![0]! + parts[parts.length - 1]![0]!
      : (parts[0] ?? email).slice(0, 2);
  return letters.toUpperCase();
}

export function UserMenu({ user }: { user: MenuUser | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  if (!user)
    return (
      <Link href="/sign-in" className="btn btn-secondary">
        Sign in with Google
      </Link>
    );

  const item =
    "block w-full rounded-md px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${user.name}${user.supporter ? " (supporter)" : ""}`}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {user.supporter && (
          <span className="hidden sm:inline-flex">
            <Badge tone="violet">Supporter</Badge>
          </span>
        )}
        {user.image ? (
          <Image
            src={user.image}
            alt=""
            width={32}
            height={32}
            unoptimized
            referrerPolicy="no-referrer"
            className="size-8 rounded-full object-cover"
          />
        ) : (
          <span className="grid size-8 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">
            {initials(user.name, user.email)}
          </span>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          className="card absolute right-0 z-20 mt-2 w-60 space-y-1 p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-gray-900">{user.name}</p>
            <p className="truncate text-xs text-gray-500">{user.email}</p>
            {user.supporter && (
              <div className="mt-1">
                <Badge tone="violet">Supporter</Badge>
              </div>
            )}
          </div>
          <Link
            role="menuitem"
            href="/account/saved"
            className={item}
            onClick={() => setOpen(false)}
          >
            Saved jobs
          </Link>
          <Link
            role="menuitem"
            href="/account/billing"
            className={item}
            onClick={() => setOpen(false)}
          >
            Billing
          </Link>
          {user.role === "admin" && (
            <Link role="menuitem" href="/sources" className={item} onClick={() => setOpen(false)}>
              Crawl settings
            </Link>
          )}
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={async () => {
              await authClient.signOut();
              clearJobDetailCache();
              setOpen(false);
              router.push("/");
              router.refresh();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

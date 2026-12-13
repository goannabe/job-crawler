import Link from "next/link";
import type { ReactNode } from "react";

export function ErrorPanel({
  code,
  title,
  message,
  children,
}: {
  code: string;
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="card mx-auto max-w-md space-y-3 p-8 text-center">
      <p className="text-sm font-semibold text-brand-link">{code}</p>
      <h1 className="text-xl font-semibold text-fg">{title}</h1>
      <p className="text-sm text-soft">{message}</p>
      <div className="flex justify-center gap-2 pt-1">
        {children}
        <Link href="/" className="btn btn-secondary">
          Back to jobs
        </Link>
      </div>
    </div>
  );
}

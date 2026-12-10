"use client";

import { useRouter } from "next/navigation";
import { APP_CONFIG } from "@ujc/core/config";
import { pageSizeChangeHref, type Params } from "@/lib/job-list-url";

export function PageSizeSelect({
  value,
  params,
  pathname = "/",
}: {
  value: number;
  params: Params;
  pathname?: string;
}) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm text-gray-600">
      <span>Per page</span>
      <select
        value={value}
        onChange={(e) => router.push(pageSizeChangeHref(pathname, params, Number(e.target.value)))}
        className="input w-auto pr-8"
        aria-label="Items per page"
      >
        {APP_CONFIG.pagination.pageSizeOptions.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

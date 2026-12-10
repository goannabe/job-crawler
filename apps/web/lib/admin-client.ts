import { useSyncExternalStore } from "react";

const STORAGE_KEY = "ujc.adminToken";
const EVENT = "ujc:admin-token";

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

export function useAdminToken(): [string | null, (token: string | null) => void] {
  const token = useSyncExternalStore(
    subscribe,
    () => window.sessionStorage.getItem(STORAGE_KEY),
    () => null,
  );
  const setToken = (next: string | null) => {
    if (next) window.sessionStorage.setItem(STORAGE_KEY, next);
    else window.sessionStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event(EVENT));
  };
  return [token, setToken];
}

export interface ApiFailure {
  status: number;
  code: string;
  message: string;
  details?: { path: string; message: string }[];
  retryAfter?: string | null;
}

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; error: ApiFailure };

export async function adminFetch<T>(
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return {
      ok: false,
      error: { status: 0, code: "network_error", message: "Could not reach the API" },
    };
  }
  const body = await res.json().catch(() => null);
  if (res.ok) return { ok: true, status: res.status, body: body as T };
  const e = body?.error;
  return {
    ok: false,
    error: {
      status: res.status,
      code: e?.code ?? "unknown_error",
      message: e?.message ?? `Request failed (${res.status})`,
      details: Array.isArray(e?.details) ? e.details : undefined,
      retryAfter: res.headers.get("retry-after"),
    },
  };
}

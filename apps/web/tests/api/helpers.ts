import { jest } from "@jest/globals";

export const TOKEN = "test-admin-token-0123456789";

export const state = { token: TOKEN as string | undefined };

export function mockEnv() {
  jest.doMock("@ujc/core/env", () => ({
    env: () => ({ ADMIN_API_TOKEN: state.token }),
  }));
}

export async function freshLimiter() {
  const { MemoryRateLimitStore, setRateLimitStore } = await import("@/lib/api/rate-limit");
  const store = new MemoryRateLimitStore();
  setRateLimitStore(store);
  return store;
}

export function request(path: string, init: RequestInit & { token?: string | null } = {}) {
  const { token, headers, ...rest } = init;
  const h = new Headers(headers);
  if (token) h.set("authorization", `Bearer ${token}`);
  if (!h.has("x-forwarded-for")) h.set("x-forwarded-for", "203.0.113.7");
  return new Request(`http://localhost${path}`, { ...rest, headers: h });
}

export const admin = (path: string, init: RequestInit = {}) =>
  request(path, { ...init, token: TOKEN });

export const jsonBody = (body: unknown): RequestInit => ({
  method: "PATCH",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function exhaust(
  call: () => Promise<Response>,
  limit: number,
): Promise<{ last: Response; all: Response[] }> {
  const all: Response[] = [];
  for (let i = 0; i <= limit; i++) all.push(await call());
  return { last: all[all.length - 1]!, all };
}

import { jest } from "@jest/globals";

export interface TestUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "user" | "admin";
}

export const ADMIN_USER: TestUser = {
  id: "admin-1",
  name: "Ada Admin",
  email: "ada@example.com",
  image: null,
  role: "admin",
};

export const NORMAL_USER: TestUser = {
  id: "user-1",
  name: "Una User",
  email: "una@example.com",
  image: null,
  role: "user",
};

export const state = { user: ADMIN_USER as TestUser | null };

export const getSessionUserSpy = jest.fn(async (_headers?: Headers) => state.user);

export function mockEnv() {
  jest.doMock("@ujc/core/env", () => ({
    env: () => ({ BETTER_AUTH_URL: "http://localhost:3000" }),
  }));
  jest.doMock("@ujc/core/auth", () => ({
    getSessionUser: (headers: Headers) => getSessionUserSpy(headers),
    getOptionalSessionUser: async () => state.user,
  }));
}

export async function freshLimiter() {
  const { MemoryRateLimitStore, setRateLimitStore } = await import("@/lib/api/rate-limit");
  const store = new MemoryRateLimitStore();
  setRateLimitStore(store);
  return store;
}

export function request(path: string, init: RequestInit = {}) {
  const { headers, ...rest } = init;
  const h = new Headers(headers);
  if (!h.has("x-forwarded-for")) h.set("x-forwarded-for", "203.0.113.7");
  return new Request(`http://localhost${path}`, { ...rest, headers: h });
}

export const admin = (path: string, init: RequestInit = {}) => request(path, init);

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

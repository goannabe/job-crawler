import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { ADMIN_USER, mockEnv, NORMAL_USER, request, state } from "./helpers";

let guards: typeof import("@/lib/api/admin");
let csrf: typeof import("@/lib/api/csrf");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  guards = await import("@/lib/api/admin");
  csrf = await import("@/lib/api/csrf");
});

beforeEach(() => {
  state.user = ADMIN_USER;
});

async function failure(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return e as { status: number; code: string };
  }
  throw new Error("expected a rejection");
}

describe("requireUser", () => {
  it("returns the session user", async () => {
    state.user = NORMAL_USER;
    await expect(guards.requireUser(request("/"))).resolves.toEqual(NORMAL_USER);
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    const err = await failure(() => guards.requireUser(request("/")));
    expect(err).toMatchObject({ status: 401, code: "unauthorized" });
  });
});

describe("requireAdmin", () => {
  it("passes an admin", async () => {
    await expect(guards.requireAdmin(request("/"))).resolves.toEqual(ADMIN_USER);
  });

  it("is 401 when signed out and 403 for a normal user", async () => {
    state.user = null;
    expect(await failure(() => guards.requireAdmin(request("/")))).toMatchObject({ status: 401 });
    state.user = NORMAL_USER;
    expect(await failure(() => guards.requireAdmin(request("/")))).toMatchObject({
      status: 403,
      code: "forbidden",
    });
  });
});

describe("checkSameOrigin", () => {
  const post = (headers: Record<string, string>, method = "POST") =>
    new Request("http://localhost:3000/api/v1/me/saved-jobs", { method, headers });
  const refused = (headers: Record<string, string>, method?: string) => {
    try {
      csrf.checkSameOrigin(post(headers, method));
    } catch (e) {
      return (e as { status: number; code: string }).code;
    }
    return null;
  };

  it("never blocks safe methods", () => {
    expect(refused({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }, "GET")).toBe(
      null,
    );
  });

  it("allows same-origin browser requests and header-less clients", () => {
    expect(refused({ origin: "http://localhost:3000" })).toBe(null);
    expect(refused({ "sec-fetch-site": "same-origin" })).toBe(null);
    expect(refused({})).toBe(null);
  });

  it.each(["POST", "PATCH", "PUT", "DELETE"])("refuses a cross-site %s", (method) => {
    expect(refused({ origin: "https://evil.example" }, method)).toBe("cross_site_request");
    expect(refused({ "sec-fetch-site": "cross-site" }, method)).toBe("cross_site_request");
    expect(refused({ "sec-fetch-site": "same-site" }, method)).toBe("cross_site_request");
  });

  it("refuses an opaque or malformed Origin", () => {
    expect(refused({ origin: "null" })).toBe("cross_site_request");
    expect(refused({ origin: "not a url" })).toBe("cross_site_request");
  });

  it("refuses a different port or scheme of the same host", () => {
    expect(refused({ origin: "http://localhost:4000" })).toBe("cross_site_request");
    expect(refused({ origin: "https://localhost:3000" })).toBe("cross_site_request");
  });
});

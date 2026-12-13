import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  ADMIN_USER,
  admin,
  exhaust,
  freshLimiter,
  mockEnv,
  NORMAL_USER,
  request,
  state,
} from "./helpers";

const setSourceVisibility = jest.fn<(key: string, visible: boolean) => Promise<unknown>>();
const listSources = jest.fn<() => Promise<unknown>>();

let errors: typeof import("@ujc/core/errors");
let list: typeof import("@/app/api/v1/sources/route");
let one: typeof import("@/app/api/v1/sources/[key]/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  jest.doMock("@ujc/core/services", () => ({
    ...jest.requireActual<object>("@ujc/core/services"),
    setSourceVisibility,
    listSources,
  }));
  errors = await import("@ujc/core/errors");
  list = await import("@/app/api/v1/sources/route");
  one = await import("@/app/api/v1/sources/[key]/route");
});

beforeEach(async () => {
  await freshLimiter();
  state.user = ADMIN_USER;
  setSourceVisibility.mockReset();
  listSources.mockReset();
});

const ctx = (key: string) => ({ params: Promise.resolve({ key }) });
const patch = (key: string, body: unknown, headers: Record<string, string> = {}) =>
  one.PATCH(
    request(`/api/v1/sources/${key}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    ctx(key),
  );

describe("PATCH /api/v1/sources/{key}", () => {
  it("hides and shows a source for an admin", async () => {
    setSourceVisibility.mockResolvedValue({ key: "apify", publicVisible: false });
    const res = await patch("apify", { publicVisible: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ key: "apify", publicVisible: false });
    expect(setSourceVisibility).toHaveBeenCalledWith("apify", false);
    setSourceVisibility.mockResolvedValue({ key: "apify", publicVisible: true });
    await patch("apify", { publicVisible: true });
    expect(setSourceVisibility).toHaveBeenLastCalledWith("apify", true);
  });

  it("is 401 when signed out and 403 for a normal user, without touching the service", async () => {
    state.user = null;
    const signedOut = await patch("apify", { publicVisible: true });
    expect(signedOut.status).toBe(401);
    expect((await signedOut.json()).error.code).toBe("unauthorized");
    state.user = NORMAL_USER;
    const normal = await patch("apify", { publicVisible: true });
    expect(normal.status).toBe(403);
    expect((await normal.json()).error.code).toBe("forbidden");
    expect(setSourceVisibility).not.toHaveBeenCalled();
  });

  it("is 404 for an unknown key", async () => {
    setSourceVisibility.mockRejectedValue(
      new errors.NotFoundError("No source with key nope", "source_not_found"),
    );
    const res = await patch("nope", { publicVisible: true });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("source_not_found");
  });

  it.each([
    ["missing flag", {}],
    ["string flag", { publicVisible: "false" }],
    ["number flag", { publicVisible: 0 }],
    ["null flag", { publicVisible: null }],
    ["extra field", { publicVisible: true, enabled: false }],
    ["other field only", { enabled: false }],
    ["array body", [true]],
  ])("is 400 for %s", async (_name, body) => {
    const res = await patch("apify", body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_input");
    expect(setSourceVisibility).not.toHaveBeenCalled();
  });

  it("is 400 for a body that is not JSON", async () => {
    const res = await patch("apify", "not json");
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_json");
  });

  it.each([".hidden", "-x", "a b", "a%2Fb", "x".repeat(101)])(
    "is 400 for the malformed key %j",
    async (key) => {
      const res = await patch(key, { publicVisible: true });
      expect(res.status).toBe(400);
      expect(setSourceVisibility).not.toHaveBeenCalled();
    },
  );

  it("refuses cross-site requests", async () => {
    const res = await patch("apify", { publicVisible: true }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("cross_site_request");
    const fetchSite = await patch(
      "apify",
      { publicVisible: true },
      { "sec-fetch-site": "cross-site" },
    );
    expect(fetchSite.status).toBe(403);
    expect(setSourceVisibility).not.toHaveBeenCalled();
  });

  it("accepts a same-origin request", async () => {
    setSourceVisibility.mockResolvedValue({ key: "apify", publicVisible: true });
    const res = await patch(
      "apify",
      { publicVisible: true },
      { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
    );
    expect(res.status).toBe(200);
  });

  it("shares the 10 per minute admin write limit", async () => {
    setSourceVisibility.mockResolvedValue({ key: "apify", publicVisible: true });
    const { last, all } = await exhaust(() => patch("apify", { publicVisible: true }), 10);
    expect(all.slice(0, 10).every((r) => r.status === 200)).toBe(true);
    expect(last.status).toBe(429);
    expect(last.headers.get("Retry-After")).not.toBeNull();
  });

  it("returns 500 without leaking internals", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    setSourceVisibility.mockRejectedValue(new Error("password=hunter2"));
    const res = await patch("apify", { publicVisible: true });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("hunter2");
    jest.restoreAllMocks();
  });
});

describe("GET /api/v1/sources", () => {
  it("lists sources with the visibility flag for an admin", async () => {
    listSources.mockResolvedValue([{ key: "apify", publicVisible: false }]);
    const res = await list.GET(admin("/api/v1/sources"), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ key: "apify", publicVisible: false }] });
  });

  it("is 401 signed out and 403 for a normal user", async () => {
    state.user = null;
    expect((await list.GET(admin("/api/v1/sources"), undefined)).status).toBe(401);
    state.user = NORMAL_USER;
    expect((await list.GET(admin("/api/v1/sources"), undefined)).status).toBe(403);
    expect(listSources).not.toHaveBeenCalled();
  });
});

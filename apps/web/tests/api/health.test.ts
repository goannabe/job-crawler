import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const queryRaw = jest.fn<(...args: unknown[]) => Promise<unknown>>();

beforeEach(() => {
  jest.resetModules();
  queryRaw.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.doMock("@ujc/core/db", () => ({ getDb: () => ({ $queryRaw: queryRaw }) }));
});

afterEach(() => {
  delete process.env.UJC_EXPECTED_MIGRATION;
  delete process.env.UJC_BUILD_SHA;
  jest.restoreAllMocks();
});

async function call() {
  const { GET } = await import("@/app/api/health/route");
  const res = await GET();
  return { status: res.status, body: await res.json() };
}

describe("GET /api/health", () => {
  it("returns 200 when the expected migration is applied", async () => {
    process.env.UJC_EXPECTED_MIGRATION = "20261213150000_role_category";
    queryRaw.mockResolvedValue([{ applied: 1 }]);
    expect(await call()).toEqual({ status: 200, body: { status: "ok" } });
  });

  it("returns 503 schema_behind when the database lacks the newest migration", async () => {
    process.env.UJC_EXPECTED_MIGRATION = "20261213150000_role_category";
    queryRaw.mockResolvedValue([]);
    expect(await call()).toEqual({
      status: 503,
      body: { status: "error", reason: "schema_behind" },
    });
  });

  it("returns 503 database_unavailable when the database is down", async () => {
    process.env.UJC_EXPECTED_MIGRATION = "20261213150000_role_category";
    queryRaw.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:5432"));
    const { status, body } = await call();
    expect(status).toBe(503);
    expect(body).toEqual({ status: "error", reason: "database_unavailable" });
  });

  it("falls back to a connectivity check without an expected migration", async () => {
    queryRaw.mockResolvedValue([{ "?column?": 1 }]);
    expect(await call()).toEqual({ status: 200, body: { status: "ok" } });
  });

  it("returns a JSON 503 and logs when the database client cannot be created", async () => {
    jest.resetModules();
    jest.doMock("@ujc/core/db", () => ({
      getDb: () => {
        throw new Error("invalid environment");
      },
    }));
    const { status, body } = await call();
    expect(status).toBe(503);
    expect(body).toEqual({ status: "error", reason: "database_unavailable" });
    expect(console.error).toHaveBeenCalled();
  });

  it("reports the build id when one was embedded at build time", async () => {
    process.env.UJC_BUILD_SHA = "abc123";
    queryRaw.mockResolvedValue([{ "?column?": 1 }]);
    expect(await call()).toEqual({ status: 200, body: { status: "ok", build: "abc123" } });
  });
});

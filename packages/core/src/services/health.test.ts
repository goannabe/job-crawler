import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { checkHealth, type HealthDb } from "./health";

const dbReturning = (rows: unknown[]) => {
  const query = jest.fn<HealthDb["$queryRaw"]>(async () => rows);
  return { db: { $queryRaw: query } as HealthDb, query };
};

const dbFailing = (message: string): HealthDb => ({
  $queryRaw: async () => {
    throw new Error(message);
  },
});

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("checkHealth", () => {
  it("is ok when the newest migration is applied", async () => {
    const { db, query } = dbReturning([{ applied: 1 }]);
    expect(await checkHealth(db, "20261213150000_role_category")).toEqual({ ok: true });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]).toContain("20261213150000_role_category");
  });

  it("reports schema_behind when the migration is not applied", async () => {
    const { db } = dbReturning([]);
    expect(await checkHealth(db, "20261213150000_role_category")).toEqual({
      ok: false,
      reason: "schema_behind",
    });
  });

  it("reports database_unavailable when the query fails and does not expose the error", async () => {
    const result = await checkHealth(dbFailing("password authentication failed"), "x");
    expect(result).toEqual({ ok: false, reason: "database_unavailable" });
    expect(JSON.stringify(result)).not.toContain("password");
  });

  it("only checks connectivity when no migration name is known", async () => {
    const { db, query } = dbReturning([]);
    expect(await checkHealth(db, undefined)).toEqual({ ok: true });
    expect(await checkHealth(db, "  ")).toEqual({ ok: true });
    expect(query).toHaveBeenCalledTimes(2);
    expect(await checkHealth(dbFailing("down"), undefined)).toEqual({
      ok: false,
      reason: "database_unavailable",
    });
  });

  it("reports schema_behind when the migrations table does not exist", async () => {
    const missing: HealthDb = {
      $queryRaw: async () => {
        throw Object.assign(new Error("Raw query failed"), {
          code: "P2010",
          meta: { code: "42P01" },
        });
      },
    };
    expect(await checkHealth(missing, "x")).toEqual({ ok: false, reason: "schema_behind" });
    const byMessage: HealthDb = {
      $queryRaw: async () => {
        throw new Error('relation "_prisma_migrations" does not exist');
      },
    };
    expect(await checkHealth(byMessage, "x")).toEqual({ ok: false, reason: "schema_behind" });
  });
});

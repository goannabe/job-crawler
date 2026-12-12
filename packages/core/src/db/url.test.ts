import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { LOCAL_DATABASE_URL, migrationDatabaseUrl, resolveDatabaseUrl } from "./url";

const pooled = "postgres://app:pw@host-pooler.example/db";
const direct = "postgres://app:pw@host.example/db";

describe("resolveDatabaseUrl", () => {
  it("uses the pooled URL for the app even when a direct URL is set", () => {
    expect(resolveDatabaseUrl({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: direct }, false)).toBe(
      pooled,
    );
  });

  it("uses the direct URL when asked and it is set", () => {
    expect(resolveDatabaseUrl({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: direct }, true)).toBe(
      direct,
    );
  });

  it("falls back to DATABASE_URL when no direct URL is set or it is blank", () => {
    expect(resolveDatabaseUrl({ DATABASE_URL: pooled }, true)).toBe(pooled);
    expect(resolveDatabaseUrl({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: "  " }, true)).toBe(
      pooled,
    );
  });

  it("falls back to the local database when nothing is set", () => {
    expect(resolveDatabaseUrl({}, false)).toBe(LOCAL_DATABASE_URL);
    expect(resolveDatabaseUrl({}, true)).toBe(LOCAL_DATABASE_URL);
  });
});

describe("migrationDatabaseUrl", () => {
  it("prefers the direct URL", () => {
    expect(migrationDatabaseUrl({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: direct })).toBe(
      direct,
    );
    expect(migrationDatabaseUrl({ DATABASE_URL: pooled })).toBe(pooled);
  });
});

describe("prisma.config.ts", () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
    jest.resetModules();
    jest.dontMock("../load-env");
  });

  async function urlWith(vars: Record<string, string | undefined>): Promise<string> {
    jest.resetModules();
    jest.doMock("../load-env", () => ({ loadRootEnv: () => null }));
    delete process.env.DATABASE_URL;
    delete process.env.DIRECT_DATABASE_URL;
    for (const [k, v] of Object.entries(vars)) if (v !== undefined) process.env[k] = v;
    const mod = (await import("../../prisma.config")) as {
      default: { datasource?: { url?: string } };
    };
    return mod.default.datasource!.url!;
  }

  it("uses DIRECT_DATABASE_URL for migrations when it is set", async () => {
    expect(await urlWith({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: direct })).toBe(direct);
  });

  it("uses DATABASE_URL when there is no direct URL", async () => {
    expect(await urlWith({ DATABASE_URL: pooled })).toBe(pooled);
  });

  it("uses the local database when neither is set", async () => {
    expect(await urlWith({})).toBe(LOCAL_DATABASE_URL);
  });
});

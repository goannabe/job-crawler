import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { migrationDatabaseUrl } from "../db/url";
import { loadRootEnv, resetLoadedForTests } from "../load-env";
import { migrateEnv, testDatabaseUrl } from "./test-db";

const testUrl = "postgres://u:p@localhost:5434/ujc_test";

describe("migrateEnv", () => {
  it("never forwards a direct database URL and points DATABASE_URL at the test database", () => {
    const env = migrateEnv(
      {
        DATABASE_URL: "postgres://prod/prod",
        DIRECT_DATABASE_URL: "postgres://prod-direct/prod",
        PATH: "/bin",
      },
      testUrl,
    );
    expect(env.DIRECT_DATABASE_URL).toBe("");
    expect(env.DATABASE_URL).toBe(testUrl);
    expect(env.PATH).toBe("/bin");
  });

  it("keeps a direct URL in .env from coming back when the child reloads the env file", () => {
    const saved = { ...process.env };
    const root = mkdtempSync(join(tmpdir(), "ujc-migrate-"));
    try {
      writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
      writeFileSync(
        join(root, ".env"),
        "DATABASE_URL=postgres://u:p@localhost:5434/ujc\nDIRECT_DATABASE_URL=postgres://u:p@ep-x.neon.tech/neondb\n",
      );
      process.env = migrateEnv(
        { PATH: "/bin", DIRECT_DATABASE_URL: "postgres://u:p@ep-x.neon.tech/neondb" },
        testUrl,
      ) as NodeJS.ProcessEnv;
      resetLoadedForTests();
      loadRootEnv(root);
      expect(migrationDatabaseUrl(process.env)).toBe(testUrl);
    } finally {
      process.env = saved;
      resetLoadedForTests();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a URL that is not a test database", () => {
    expect(() => migrateEnv({}, "postgres://u:p@host/ujc")).toThrow("_test");
  });
});

describe("testDatabaseUrl", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("refuses to derive a test database on a remote host", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgres://u:p@ep-x-pooler.neon.tech/neondb";
    expect(() => testDatabaseUrl()).toThrow("Refusing");
  });

  it("derives ujc_test on a local host", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgres://u:p@localhost:5434/ujc";
    expect(testDatabaseUrl()).toContain("/ujc_test");
  });
});

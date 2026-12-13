import { afterAll, describe, expect, it } from "@jest/globals";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { checkHealth } from "../services";
import { db, disconnect } from "./helpers";

afterAll(disconnect);

const migrationsDir = join(__dirname, "../../prisma/migrations");
const newest = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort()
  .at(-1)!;

describe("checkHealth against the migrated database", () => {
  it("is ok when the newest migration folder is applied", async () => {
    expect(await checkHealth(db(), newest)).toEqual({ ok: true });
  });

  it("reports schema_behind for a migration the database has not applied", async () => {
    expect(await checkHealth(db(), "99991231235959_not_applied_yet")).toEqual({
      ok: false,
      reason: "schema_behind",
    });
  });

  it("reports schema_behind for a migration that started but never finished", async () => {
    const name = "99991231000000_half_applied";
    await db().$executeRaw`
      INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, applied_steps_count)
      VALUES (gen_random_uuid()::text, 'x', ${name}, now(), 0)`;
    try {
      expect(await checkHealth(db(), name)).toEqual({ ok: false, reason: "schema_behind" });
    } finally {
      await db().$executeRaw`DELETE FROM _prisma_migrations WHERE migration_name = ${name}`;
    }
  });
});

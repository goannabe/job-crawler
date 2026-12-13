export type HealthReason = "database_unavailable" | "schema_behind";

export type HealthResult = { ok: true } | { ok: false; reason: HealthReason };

export interface HealthDb {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

function isMissingTable(err: unknown): boolean {
  const e = err as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  if (e?.code === "42P01" || e?.meta?.code === "42P01") return true;
  return (
    typeof e?.message === "string" &&
    /42P01|relation "_prisma_migrations" does not exist/.test(e.message)
  );
}

export async function checkHealth(
  db: HealthDb,
  expectedMigration: string | undefined,
): Promise<HealthResult> {
  const expected = expectedMigration?.trim();
  try {
    if (!expected) {
      await db.$queryRaw`SELECT 1`;
      return { ok: true };
    }
    const rows = (await db.$queryRaw`
      SELECT 1 AS applied
      FROM _prisma_migrations
      WHERE migration_name = ${expected}
        AND finished_at IS NOT NULL
        AND rolled_back_at IS NULL
      LIMIT 1`) as unknown[];
    return rows.length > 0 ? { ok: true } : { ok: false, reason: "schema_behind" };
  } catch (err) {
    console.error("health check failed:", (err as Error).message);
    if (isMissingTable(err)) return { ok: false, reason: "schema_behind" };
    return { ok: false, reason: "database_unavailable" };
  }
}

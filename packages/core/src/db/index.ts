import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

export * from "./schema";
export { schema };

export type Db = PostgresJsDatabase<typeof schema>;

// Cache on globalThis so Next.js hot reloads don't open a new pool on every edit.
const g = globalThis as unknown as { __ujcSql?: postgres.Sql; __ujcDb?: Db };

/** Raw SQL client (postgres.js) — used for the hand-written search queries. */
export function getSql(): postgres.Sql {
  g.__ujcSql ??= postgres(env().DATABASE_URL, { max: 10, onnotice: () => {} });
  return g.__ujcSql;
}

/** Typed query builder (Drizzle) — used for writes and simple reads. */
export function getDb(): Db {
  g.__ujcDb ??= drizzle(getSql(), { schema });
  return g.__ujcDb;
}

export async function closeDb(): Promise<void> {
  await g.__ujcSql?.end({ timeout: 5 });
  g.__ujcSql = undefined;
  g.__ujcDb = undefined;
}

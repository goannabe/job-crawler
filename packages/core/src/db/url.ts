export const LOCAL_DATABASE_URL = "postgres://ujc:ujc@localhost:5434/ujc";

export interface DatabaseUrlVars {
  DATABASE_URL?: string | undefined;
  DIRECT_DATABASE_URL?: string | undefined;
}

const present = (v: string | undefined) => (v && v.trim() !== "" ? v.trim() : undefined);

export function resolveDatabaseUrl(vars: DatabaseUrlVars, preferDirect: boolean): string {
  const direct = present(vars.DIRECT_DATABASE_URL);
  const pooled = present(vars.DATABASE_URL);
  if (preferDirect && direct) return direct;
  return pooled ?? LOCAL_DATABASE_URL;
}

export function migrationDatabaseUrl(vars: DatabaseUrlVars): string {
  return resolveDatabaseUrl(vars, true);
}

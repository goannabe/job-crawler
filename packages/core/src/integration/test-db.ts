import { PrismaPg } from "@prisma/adapter-pg";
import { loadRootEnv } from "../load-env";
import { PrismaClient } from "../generated/prisma/client";

const DEFAULT_URL = "postgres://ujc:ujc@localhost:5434/ujc";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "postgres"]);
const TEST_DB_NAME = /^[a-z0-9_]+_test$/;

export function testDatabaseUrl(): string {
  loadRootEnv();
  if (process.env.TEST_DATABASE_URL) return assertTestUrl(process.env.TEST_DATABASE_URL);
  const url = new URL(process.env.DATABASE_URL ?? DEFAULT_URL);
  if (!LOCAL_HOSTS.has(url.hostname))
    throw new Error(
      `Refusing to derive a test database from DATABASE_URL on host "${url.hostname}". Set TEST_DATABASE_URL to run integration tests against another server.`,
    );
  url.pathname = "/ujc_test";
  return assertTestUrl(url.toString());
}

export function assertTestUrl(url: string): string {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!TEST_DB_NAME.test(name)) {
    throw new Error(
      `Refusing to run integration tests against "${name}": the name must end in _test.`,
    );
  }
  return url;
}

export async function ensureDatabase(url: string): Promise<void> {
  const target = new URL(assertTestUrl(url));
  const name = target.pathname.replace(/^\//, "");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: admin.toString(), max: 1 }),
  });
  try {
    const found = await client.$queryRaw<{ datname: string }[]>`
      SELECT datname FROM pg_database WHERE datname = ${name}`;
    if (!found.length) await client.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await client.$disconnect();
  }
}

export function migrateEnv(
  base: Record<string, string | undefined>,
  url: string,
): Record<string, string | undefined> {
  return { ...base, DIRECT_DATABASE_URL: "", DATABASE_URL: assertTestUrl(url) };
}

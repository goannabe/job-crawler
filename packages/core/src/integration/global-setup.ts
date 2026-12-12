import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ensureDatabase, migrateEnv, testDatabaseUrl } from "./test-db";

export default async function globalSetup(): Promise<void> {
  const url = testDatabaseUrl();
  await ensureDatabase(url);
  process.env.DATABASE_URL = url;
  process.env.DIRECT_DATABASE_URL = "";
  const coreDir = join(__dirname, "../..");
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: coreDir,
    env: migrateEnv(process.env, url),
    stdio: "pipe",
  });
}

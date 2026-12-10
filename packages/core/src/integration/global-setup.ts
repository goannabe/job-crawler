import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ensureDatabase, testDatabaseUrl } from "./test-db";

export default async function globalSetup(): Promise<void> {
  const url = testDatabaseUrl();
  await ensureDatabase(url);
  process.env.DATABASE_URL = url;
  const coreDir = join(__dirname, "../..");
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: coreDir,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}

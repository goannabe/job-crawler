import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "dotenv";

function isRepoRoot(dir: string): boolean {
  const pkg = join(dir, "package.json");
  if (!existsSync(pkg)) return false;
  try {
    return Array.isArray(JSON.parse(readFileSync(pkg, "utf8")).workspaces);
  } catch {
    return false;
  }
}

let loaded = false;

export function loadRootEnv(start: string = process.cwd()): string | null {
  if (loaded) return null;
  loaded = true;
  let dir = start;
  for (;;) {
    const candidate = join(dir, ".env");
    if (existsSync(candidate)) {
      config({ path: candidate, quiet: true });
      return candidate;
    }
    const parent = dirname(dir);
    if (isRepoRoot(dir) || parent === dir) return null;
    dir = parent;
  }
}

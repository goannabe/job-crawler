import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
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

export const DEFAULT_ENV_FILE = ".env";

export function resetLoadedForTests(): void {
  loaded = false;
}

function findRepoRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    if (isRepoRoot(dir)) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function loadExplicit(name: string, start: string): string {
  const base = findRepoRoot(start) ?? start;
  const file = isAbsolute(name) ? name : resolve(base, name);
  if (!existsSync(file))
    throw new Error(`UJC_ENV_FILE is set to "${name}" but ${file} does not exist.`);
  config({ path: file, quiet: true });
  return file;
}

export function loadRootEnv(start: string = process.cwd()): string | null {
  if (loaded) return null;
  loaded = true;
  const explicit = process.env.UJC_ENV_FILE?.trim();
  if (explicit && explicit !== DEFAULT_ENV_FILE) return loadExplicit(explicit, start);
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

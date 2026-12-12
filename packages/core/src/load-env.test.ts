import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { loadRootEnv, resetLoadedForTests } from "./load-env";

let root: string;
const saved = { ...process.env };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ujc-env-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
  mkdirSync(join(root, "packages", "core"), { recursive: true });
  for (const k of ["UJC_ENV_FILE", "LOADENV_A", "LOADENV_B"]) delete process.env[k];
  resetLoadedForTests();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  process.env = { ...saved };
  resetLoadedForTests();
});

describe("loadRootEnv", () => {
  it("loads .env from the repo root by default", () => {
    writeFileSync(join(root, ".env"), "LOADENV_A=from-dot-env\n");
    expect(loadRootEnv(join(root, "packages", "core"))).toBe(join(root, ".env"));
    expect(process.env.LOADENV_A).toBe("from-dot-env");
  });

  it("returns null when there is no .env", () => {
    expect(loadRootEnv(join(root, "packages", "core"))).toBeNull();
  });

  it("loads UJC_ENV_FILE relative to the repo root instead of .env", () => {
    writeFileSync(join(root, ".env"), "LOADENV_A=local\n");
    writeFileSync(join(root, ".env.production"), "LOADENV_B=prod\n");
    process.env.UJC_ENV_FILE = ".env.production";
    expect(loadRootEnv(join(root, "packages", "core"))).toBe(join(root, ".env.production"));
    expect(process.env.LOADENV_B).toBe("prod");
    expect(process.env.LOADENV_A).toBeUndefined();
  });

  it("throws instead of falling back to .env when the named file is missing", () => {
    writeFileSync(join(root, ".env"), "LOADENV_A=local\n");
    process.env.UJC_ENV_FILE = ".env.production";
    expect(() => loadRootEnv(join(root, "packages", "core"))).toThrow("does not exist");
    expect(process.env.LOADENV_A).toBeUndefined();
  });

  it("treats the default value .env as no override, so Docker containers are unaffected", () => {
    process.env.UJC_ENV_FILE = ".env";
    expect(loadRootEnv(join(root, "packages", "core"))).toBeNull();
  });

  it("does not override variables already set in the shell", () => {
    writeFileSync(join(root, ".env.production"), "LOADENV_B=prod\n");
    process.env.UJC_ENV_FILE = ".env.production";
    process.env.LOADENV_B = "shell";
    loadRootEnv(root);
    expect(process.env.LOADENV_B).toBe("shell");
  });
});

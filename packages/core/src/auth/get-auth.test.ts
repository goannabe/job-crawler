import { afterEach, describe, expect, it, jest } from "@jest/globals";

type AuthModule = typeof import("./index");

const original = process.env.NODE_ENV;
const mutableEnv = process.env as Record<string, string | undefined>;

afterEach(() => {
  mutableEnv.NODE_ENV = original;
  jest.resetModules();
  (globalThis as { __ujcAuth?: unknown }).__ujcAuth = undefined;
  (globalThis as { __ujcAuthOwner?: unknown }).__ujcAuthOwner = undefined;
});

async function loadTwice(nodeEnv: string): Promise<[AuthModule, AuthModule]> {
  mutableEnv.NODE_ENV = nodeEnv;
  let first!: AuthModule;
  let second!: AuthModule;
  await jest.isolateModulesAsync(async () => {
    first = await import("./index");
  });
  await jest.isolateModulesAsync(async () => {
    second = await import("./index");
  });
  return [first, second];
}

describe("getAuth caching", () => {
  it("keeps one instance across module reloads outside development", async () => {
    const [first, second] = await loadTwice("production");
    mutableEnv.BETTER_AUTH_SECRET = "x".repeat(40);
    const a = first.getAuth();
    expect(second.getAuth()).toBe(a);
    expect(first.getAuth()).toBe(a);
    delete mutableEnv.BETTER_AUTH_SECRET;
  });

  it("rebuilds the instance after the module is reloaded in development", async () => {
    const [first, second] = await loadTwice("development");
    const a = first.getAuth();
    expect(first.getAuth()).toBe(a);
    const b = second.getAuth();
    expect(b).not.toBe(a);
    expect(second.getAuth()).toBe(b);
  });

  it("still lets resetAuth drop the cached instance", async () => {
    const [first] = await loadTwice("test");
    const a = first.getAuth();
    expect(first.getAuth()).toBe(a);
    first.resetAuth();
    expect(first.getAuth()).not.toBe(a);
  });
});

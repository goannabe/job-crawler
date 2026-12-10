import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beat, startHeartbeat } from "./heartbeat";

describe("heartbeat", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ujc-heartbeat-"));
    file = join(dir, "beat");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes the file when the check passes", async () => {
    const ok = await beat({ file, check: async () => "PONG", log: () => {} });
    expect(ok).toBe(true);
    expect(Number(readFileSync(file, "utf8"))).toBeGreaterThan(0);
  });

  it("does not write the file and logs when the check fails", async () => {
    const log = jest.fn();
    const ok = await beat({
      file,
      check: async () => {
        throw new Error("redis down");
      },
      log,
    });
    expect(ok).toBe(false);
    expect(existsSync(file)).toBe(false);
    expect(log).toHaveBeenCalledWith("heartbeat skipped: redis down");
  });

  it("beats immediately on start and stops when asked", async () => {
    const check = jest.fn(async () => "PONG");
    const stop = startHeartbeat({ file, check, log: () => {} }, 60_000);
    await new Promise((r) => setTimeout(r, 50));
    stop();
    expect(check).toHaveBeenCalledTimes(1);
    expect(existsSync(file)).toBe(true);
  });

  it("beats again on the interval", async () => {
    const check = jest.fn(async () => "PONG");
    const stop = startHeartbeat({ file, check, log: () => {} }, 20);
    await new Promise((r) => setTimeout(r, 150));
    stop();
    expect(check.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("writes the file once a failed beat is followed by a good one", async () => {
    let fail = true;
    const deps = {
      file,
      check: async () => {
        if (fail) throw new Error("redis down");
        return "PONG";
      },
      log: () => {},
    };
    expect(await beat(deps)).toBe(false);
    expect(existsSync(file)).toBe(false);
    fail = false;
    expect(await beat(deps)).toBe(true);
    expect(existsSync(file)).toBe(true);
  });
});

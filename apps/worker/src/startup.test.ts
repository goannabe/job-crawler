import { describe, expect, it, jest } from "@jest/globals";
import { initScheduler, type SchedulerStartupDeps } from "./startup";

const schedule = (enabled: boolean) => ({
  enabled,
  cron: "0 6 * * 1,4",
  timezone: "Europe/London",
});

function deps(over: Partial<SchedulerStartupDeps> & { enabled?: boolean } = {}) {
  const log = jest.fn<(m: string) => void>();
  const sync = jest.fn<SchedulerStartupDeps["sync"]>(async () => undefined);
  const drain = jest.fn<SchedulerStartupDeps["drain"]>(async () => undefined);
  const d: SchedulerStartupDeps = {
    getSettings: async () => ({ schedule: schedule(over.enabled ?? false) }),
    sync,
    drain,
    log,
    ...over,
  };
  return { d, log, sync, drain };
}

describe("initScheduler", () => {
  it("syncs and reports on when the schedule is enabled, without draining", async () => {
    const { d, sync, drain, log } = deps({ enabled: true });
    expect(await initScheduler(d)).toBe("on");
    expect(sync).toHaveBeenCalledWith(schedule(true));
    expect(drain).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("schedule on"));
  });

  it("syncs and drains pending scheduler jobs when disabled", async () => {
    const { d, sync, drain } = deps({ enabled: false });
    expect(await initScheduler(d)).toBe("off");
    expect(sync).toHaveBeenCalledWith(schedule(false));
    expect(drain).toHaveBeenCalledTimes(1);
  });

  it("survives a failed sync: logs and returns instead of throwing", async () => {
    const { d, log } = deps({
      enabled: true,
      sync: async () => {
        throw new Error("Invalid explicit day of month definition");
      },
    });
    await expect(initScheduler(d)).resolves.toBe("failed");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Invalid explicit day of month"));
  });

  it("survives settings that cannot be read", async () => {
    const { d } = deps({
      getSettings: async () => {
        throw new Error("db down");
      },
    });
    await expect(initScheduler(d)).resolves.toBe("failed");
  });
});

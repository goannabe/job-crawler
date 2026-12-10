import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, jest } from "@jest/globals";
import { SCHEDULER_ID, SCHEDULE_TIMEZONE, syncSchedule, type SchedulerQueue } from "./schedule";

function fakeQueue() {
  const upsertJobScheduler = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
  const removeJobScheduler = jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => true);
  return {
    queue: { upsertJobScheduler, removeJobScheduler } as unknown as SchedulerQueue,
    upsertJobScheduler,
    removeJobScheduler,
  };
}

describe("syncSchedule", () => {
  it("upserts the job scheduler with the cron and Europe/London timezone when enabled", async () => {
    const { queue, upsertJobScheduler, removeJobScheduler } = fakeQueue();
    const outcome = await syncSchedule({ enabled: true, cron: "0 6 * * 1,4" }, queue);
    expect(outcome).toBe("upserted");
    expect(upsertJobScheduler).toHaveBeenCalledTimes(1);
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      SCHEDULER_ID,
      { pattern: "0 6 * * 1,4", tz: SCHEDULE_TIMEZONE },
      { name: SCHEDULER_ID },
    );
    expect(removeJobScheduler).not.toHaveBeenCalled();
  });

  it("removes the job scheduler when disabled", async () => {
    const { queue, upsertJobScheduler, removeJobScheduler } = fakeQueue();
    const outcome = await syncSchedule({ enabled: false, cron: "0 6 * * 1,4" }, queue);
    expect(outcome).toBe("removed");
    expect(removeJobScheduler).toHaveBeenCalledWith(SCHEDULER_ID);
    expect(upsertJobScheduler).not.toHaveBeenCalled();
  });

  it("uses the new cron when called again (idempotent upsert by id)", async () => {
    const { queue, upsertJobScheduler } = fakeQueue();
    await syncSchedule({ enabled: true, cron: "0 6 * * 1,4" }, queue);
    await syncSchedule({ enabled: true, cron: "30 7 * * *" }, queue);
    expect(upsertJobScheduler).toHaveBeenLastCalledWith(
      SCHEDULER_ID,
      { pattern: "30 7 * * *", tz: SCHEDULE_TIMEZONE },
      { name: SCHEDULER_ID },
    );
  });
});

describe("crawl schedule defaults", () => {
  it("ships off, at 06:00 on Monday and Thursday, in London time", () => {
    expect(SCHEDULE_TIMEZONE).toBe("Europe/London");
    const migration = readFileSync(
      join(__dirname, "../prisma/migrations/20261210121049_crawl_settings/migration.sql"),
      "utf8",
    );
    expect(migration).toContain(`"schedule_enabled" BOOLEAN NOT NULL DEFAULT false`);
    expect(migration).toContain(`"schedule_cron" TEXT NOT NULL DEFAULT '0 6 * * 1,4'`);
  });

  it("does not ask BullMQ to run the schedule immediately", async () => {
    const { queue, upsertJobScheduler } = fakeQueue();
    await syncSchedule({ enabled: true, cron: "0 6 * * 1,4" }, queue);
    const [, repeat] = upsertJobScheduler.mock.calls[0]!;
    expect(repeat).not.toHaveProperty("immediately");
    expect(repeat).not.toHaveProperty("startDate");
  });
});

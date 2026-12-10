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

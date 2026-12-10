import type { Queue } from "bullmq";
import { getQueue, QUEUES } from "./queue";
import { APP_CONFIG } from "./config";

export const SCHEDULE_TIMEZONE = APP_CONFIG.crawl.scheduleTimezone;
export const SCHEDULER_ID = "crawl-all";

export type SchedulerQueue = Pick<Queue, "upsertJobScheduler" | "removeJobScheduler">;

export async function syncSchedule(
  schedule: { enabled: boolean; cron: string },
  queue: SchedulerQueue = getQueue(QUEUES.scheduler),
): Promise<"upserted" | "removed"> {
  if (!schedule.enabled) {
    await queue.removeJobScheduler(SCHEDULER_ID);
    return "removed";
  }
  await queue.upsertJobScheduler(
    SCHEDULER_ID,
    { pattern: schedule.cron, tz: SCHEDULE_TIMEZONE },
    { name: SCHEDULER_ID },
  );
  return "upserted";
}

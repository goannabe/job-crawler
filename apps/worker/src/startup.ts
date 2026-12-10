export interface SchedulerSettings {
  schedule: { enabled: boolean; cron: string; timezone: string };
}

export interface SchedulerStartupDeps {
  getSettings: () => Promise<SchedulerSettings>;
  sync: (schedule: SchedulerSettings["schedule"]) => Promise<unknown>;
  drain: () => Promise<unknown>;
  log: (msg: string) => void;
}

export async function initScheduler(deps: SchedulerStartupDeps): Promise<"on" | "off" | "failed"> {
  try {
    const { schedule } = await deps.getSettings();
    await deps.sync(schedule);
    if (schedule.enabled) {
      deps.log(`worker started — schedule on: "${schedule.cron}" (${schedule.timezone})`);
      return "on";
    }
    await deps.drain();
    deps.log("worker started — schedule off in crawl settings, crawls are manual only");
    return "off";
  } catch (err) {
    deps.log(
      `worker started — could not sync the schedule, continuing without it: ${(err as Error).message}`,
    );
    return "failed";
  }
}

import { APP_CONFIG } from "@ujc/core/config";
import { closeDb } from "@ujc/core/db";
import {
  cleanupEmptyClusters,
  enqueueAllEnabled,
  enqueueProcess,
  processRawBatch,
  runFetch,
} from "@ujc/core/pipeline";
import { syncSchedule } from "@ujc/core/schedule";
import { getCrawlSettings } from "@ujc/core/services";
import {
  closeQueues,
  getQueue,
  QUEUES,
  redisConnection,
  type FetchJobData,
  type ProcessJobData,
} from "@ujc/core/queue";
import { Worker } from "bullmq";
import { HEARTBEAT_FILE, startHeartbeat } from "./heartbeat";
import { initScheduler } from "./startup";

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const connection = redisConnection();
const expireQueuedBefore = new Date(Date.now() - APP_CONFIG.crawl.staleRunMs);

const fetchWorker = new Worker<FetchJobData>(
  QUEUES.fetch,
  async (job) => {
    const { sourceId, runId } = job.data;
    return runFetch(sourceId, runId, (rawIds) => enqueueProcess(runId, rawIds), log, {
      expireQueuedBefore,
    });
  },
  { connection, concurrency: 2 },
);

const processWorker = new Worker<ProcessJobData>(
  QUEUES.process,
  async (job) => processRawBatch(job.data.runId, job.data.rawIds, log),
  { connection, concurrency: 4 },
);

function watch(w: Worker) {
  w.on("failed", (job, err) => log(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => log(`[${w.name}] error: ${err.message}`));
}

const schedulerWorker = new Worker(
  QUEUES.scheduler,
  async () => {
    const { schedule } = await getCrawlSettings();
    if (!schedule.enabled) {
      log("scheduler: schedule is off in crawl settings, skipping");
      return;
    }
    const runs = await enqueueAllEnabled("schedule", 0, log);
    const removed = await cleanupEmptyClusters();
    log(
      `scheduler: queued ${runs.filter((r) => !r.alreadyActive).length} crawls, removed ${removed} empty clusters`,
    );
  },
  { connection, concurrency: 1 },
);

watch(fetchWorker);
watch(processWorker);
watch(schedulerWorker);

async function main() {
  startHeartbeat(
    {
      file: HEARTBEAT_FILE,
      check: () => getQueue(QUEUES.scheduler).getJobCounts(),
      log,
    },
    15_000,
  );
  await initScheduler({
    getSettings: getCrawlSettings,
    sync: syncSchedule,
    drain: () => getQueue(QUEUES.scheduler).drain(true),
    log,
  });
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received, finishing in-flight jobs...`);
  await Promise.all([fetchWorker.close(), processWorker.close(), schedulerWorker.close()]);
  await closeQueues();
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

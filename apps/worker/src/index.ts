import { closeDb } from "@ujc/core/db";
import { env } from "@ujc/core/env";
import {
  cleanupEmptyClusters,
  enqueueAllEnabled,
  enqueueProcess,
  processRawBatch,
  runFetch,
  STALE_RUN_MS,
} from "@ujc/core/pipeline";
import {
  closeQueues,
  getQueue,
  QUEUES,
  redisConnection,
  type FetchJobData,
  type ProcessJobData,
} from "@ujc/core/queue";
import { Worker } from "bullmq";

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const connection = redisConnection();
const expireQueuedBefore = new Date(Date.now() - STALE_RUN_MS);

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

let schedulerWorker: Worker | null = null;

function watch(w: Worker) {
  w.on("failed", (job, err) => log(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => log(`[${w.name}] error: ${err.message}`));
}
watch(fetchWorker);
watch(processWorker);

function startSchedulerWorker() {
  schedulerWorker = new Worker(
    QUEUES.scheduler,
    async () => {
      const runs = await enqueueAllEnabled(
        "schedule",
        Math.floor(env().CRAWL_INTERVAL_MINUTES / 2),
      );
      const removed = await cleanupEmptyClusters();
      log(
        `scheduler: queued ${runs.filter((r) => !r.alreadyActive).length} crawls, removed ${removed} empty clusters`,
      );
    },
    { connection, concurrency: 1 },
  );
  watch(schedulerWorker);
}

async function main() {
  const e = env();
  const scheduler = getQueue(QUEUES.scheduler);
  if (e.ENABLE_SCHEDULER) {
    await scheduler.upsertJobScheduler(
      "crawl-all",
      { every: e.CRAWL_INTERVAL_MINUTES * 60_000 },
      { name: "crawl-all" },
    );
    startSchedulerWorker();
    log(`worker started — scheduler on, crawling every ${e.CRAWL_INTERVAL_MINUTES} min`);
  } else {
    await scheduler.removeJobScheduler("crawl-all");
    await scheduler.drain(true);
    log("worker started — scheduler off (ENABLE_SCHEDULER=false), crawls are manual only");
  }
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received, finishing in-flight jobs...`);
  await Promise.all([fetchWorker.close(), processWorker.close(), schedulerWorker?.close()]);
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

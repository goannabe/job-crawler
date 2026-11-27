import { closeDb } from "@ujc/core/db";
import { env } from "@ujc/core/env";
import {
  cleanupEmptyClusters,
  enqueueAllEnabled,
  enqueueProcess,
  processRawBatch,
  runFetch,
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

// Stage 1 — fetch. Low concurrency: these are network-bound and we want to be polite.
const fetchWorker = new Worker<FetchJobData>(
  QUEUES.fetch,
  async (job) => {
    const { sourceId, runId } = job.data;
    return runFetch(sourceId, runId, (rawIds) => enqueueProcess(runId, rawIds), log);
  },
  { connection, concurrency: 2 },
);

// Stage 2 — normalise + dedupe. CPU/DB-bound, can run wider.
const processWorker = new Worker<ProcessJobData>(
  QUEUES.process,
  async (job) => processRawBatch(job.data.runId, job.data.rawIds, log),
  { connection, concurrency: 4 },
);

// Scheduler — BullMQ job scheduler fires "crawl-all" on an interval.
// Disable with ENABLE_SCHEDULER=false when a Kubernetes CronJob triggers crawls instead.
const schedulerWorker = new Worker(
  QUEUES.scheduler,
  async () => {
    // BullMQ fires an `every` scheduler immediately on start; skipping fresh sources keeps restarts cheap.
    const runs = await enqueueAllEnabled("schedule", Math.floor(env().CRAWL_INTERVAL_MINUTES / 2));
    const removed = await cleanupEmptyClusters();
    log(
      `scheduler: queued ${runs.filter((r) => !r.alreadyActive).length} crawls, removed ${removed} empty clusters`,
    );
  },
  { connection, concurrency: 1 },
);

for (const w of [fetchWorker, processWorker, schedulerWorker]) {
  w.on("failed", (job, err) => log(`[${w.name}] job ${job?.id} failed: ${err.message}`));
  w.on("error", (err) => log(`[${w.name}] error: ${err.message}`));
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
    log(`worker started — scheduler on, crawling every ${e.CRAWL_INTERVAL_MINUTES} min`);
  } else {
    await scheduler.removeJobScheduler("crawl-all");
    log("worker started — scheduler off (ENABLE_SCHEDULER=false)");
  }
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received, finishing in-flight jobs...`);
  // Graceful: stop taking new jobs, let current ones finish — matters for K8s rolling updates.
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

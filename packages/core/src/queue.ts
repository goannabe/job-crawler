import { Queue, type ConnectionOptions } from "bullmq";
import { env } from "./env";

/**
 * Two-stage pipeline, one queue per stage:
 *   crawl-fetch   : run a source adapter, store raw payloads, fan out to crawl-process
 *   crawl-process : normalise a batch of raw payloads, upsert jobs, assign dedupe clusters
 * Separate queues let each stage scale independently (e.g. KEDA on queue depth later).
 */
export const QUEUES = {
  fetch: "crawl-fetch",
  process: "crawl-process",
  scheduler: "crawl-scheduler",
} as const;

export interface FetchJobData {
  sourceId: number;
  runId: number;
}

export interface ProcessJobData {
  runId: number;
  rawIds: number[];
}

export function redisConnection(): ConnectionOptions {
  const url = new URL(env().REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === "rediss:" ? {} : undefined,
    // Required by BullMQ workers (blocking commands must not be retried by ioredis).
    maxRetriesPerRequest: null,
  };
}

const g = globalThis as unknown as { __ujcQueues?: Map<string, Queue> };

export function getQueue<T = unknown>(name: string): Queue<T> {
  g.__ujcQueues ??= new Map();
  let q = g.__ujcQueues.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: redisConnection(),
      defaultJobOptions: {
        removeOnComplete: { age: 24 * 3600, count: 1000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
    g.__ujcQueues.set(name, q);
  }
  return q as Queue<T>;
}

export async function closeQueues(): Promise<void> {
  if (!g.__ujcQueues) return;
  await Promise.all([...g.__ujcQueues.values()].map((q) => q.close()));
  g.__ujcQueues.clear();
}

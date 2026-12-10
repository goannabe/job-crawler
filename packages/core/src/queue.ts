import IORedis, { type RedisOptions } from "ioredis";
import { Queue, type ConnectionOptions } from "bullmq";
import { APP_CONFIG } from "./config";
import { env } from "./env";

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
    maxRetriesPerRequest: null,
  };
}

const g = globalThis as unknown as { __ujcQueues?: Map<string, Queue>; __ujcStrict?: IORedis };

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
  const strict = g.__ujcStrict;
  g.__ujcStrict = undefined;
  if (strict) await strict.quit().catch(() => strict.disconnect());
  if (!g.__ujcQueues) return;
  await Promise.all([...g.__ujcQueues.values()].map((q) => q.close()));
  g.__ujcQueues.clear();
}

export interface RedisCommands {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export async function redisClient(): Promise<RedisCommands> {
  return (await getQueue(QUEUES.scheduler).client) as unknown as RedisCommands;
}

function strictClient(): IORedis {
  if (!g.__ujcStrict || g.__ujcStrict.status === "end") {
    const client = new IORedis({
      ...(redisConnection() as RedisOptions),
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });
    client.on("error", () => undefined);
    g.__ujcStrict = client;
    readyWait = undefined;
  }
  return g.__ujcStrict;
}

let readyWait: Promise<void> | undefined;

function untilReady(client: IORedis): Promise<void> {
  if (client.status === "ready") return Promise.resolve();
  readyWait ??= new Promise<void>((resolve) => {
    client.once("ready", () => {
      readyWait = undefined;
      resolve();
    });
  });
  if (client.status === "wait") client.connect().catch(() => undefined);
  return readyWait;
}

export async function strictRedisClient(
  timeoutMs: number = APP_CONFIG.http.throttleRedisTimeoutMs,
): Promise<RedisCommands> {
  const client = strictClient();
  await withTimeout(untilReady(client), timeoutMs, "redis connection");
  return client as unknown as RedisCommands;
}

export function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

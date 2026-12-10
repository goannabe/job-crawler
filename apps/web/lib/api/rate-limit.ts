import { APP_CONFIG } from "@ujc/core/config";
import { getQueue, QUEUES } from "@ujc/core/queue";

export interface RateLimitHit {
  count: number;
  resetAtMs: number;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<RateLimitHit>;
}

export const RATE_LIMITS = {
  read: { limit: APP_CONFIG.rateLimit.read, windowMs: APP_CONFIG.rateLimit.windowMs },
  write: { limit: APP_CONFIG.rateLimit.adminWrite, windowMs: APP_CONFIG.rateLimit.windowMs },
  webhook: { limit: APP_CONFIG.rateLimit.webhook, windowMs: APP_CONFIG.rateLimit.windowMs },
  userWrite: { limit: APP_CONFIG.rateLimit.userWrite, windowMs: APP_CONFIG.rateLimit.windowMs },
} as const;

export type RateLimitKind = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtSeconds: number;
  retryAfterSeconds: number;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, RateLimitHit>();

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const now = this.now();
    const current = this.windows.get(key);
    if (!current || current.resetAtMs <= now) {
      const fresh = { count: 1, resetAtMs: now + windowMs };
      this.windows.set(key, fresh);
      return { ...fresh };
    }
    current.count += 1;
    return { ...current };
  }
}

const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) ttl = tonumber(ARGV[1]) end
return {count, ttl}
`;

interface EvalClient {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
}

const REDIS_TIMEOUT_MS = 1000;

export class RedisRateLimitStore implements RateLimitStore {
  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const run = async () => {
      const client = (await getQueue(QUEUES.scheduler).client) as unknown as EvalClient;
      return (await client.eval(HIT_SCRIPT, 1, key, String(windowMs))) as [number, number];
    };
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("rate limit store timed out")), REDIS_TIMEOUT_MS).unref(),
    );
    const [count, ttl] = await Promise.race([run(), timeout]);
    return { count, resetAtMs: Date.now() + ttl };
  }
}

let store: RateLimitStore | undefined;

export function getRateLimitStore(): RateLimitStore {
  store ??= new RedisRateLimitStore();
  return store;
}

export function setRateLimitStore(next: RateLimitStore | undefined): void {
  store = next;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function checkRateLimit(
  req: Request,
  kind: RateLimitKind,
  rateStore: RateLimitStore = getRateLimitStore(),
  now: () => number = Date.now,
): Promise<RateLimitResult | null> {
  const { limit, windowMs } = RATE_LIMITS[kind];
  try {
    const { count, resetAtMs } = await rateStore.hit(`ujc:rl:${kind}:${clientIp(req)}`, windowMs);
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now()) / 1000));
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAtSeconds: Math.ceil(resetAtMs / 1000),
      retryAfterSeconds,
    };
  } catch (err) {
    console.error("rate limiting unavailable, allowing request:", (err as Error).message);
    return null;
  }
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetAtSeconds),
  };
}

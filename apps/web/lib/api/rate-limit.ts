import { APP_CONFIG } from "@ujc/core/config";
import { strictRedisClient } from "@ujc/core/queue";

export interface RateLimitHit {
  count: number;
  resetAtMs: number;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<RateLimitHit>;
  peek(key: string, windowMs: number): Promise<RateLimitHit | null>;
}

export const RATE_LIMITS = {
  read: { limit: APP_CONFIG.rateLimit.read, windowMs: APP_CONFIG.rateLimit.windowMs },
  write: { limit: APP_CONFIG.rateLimit.adminWrite, windowMs: APP_CONFIG.rateLimit.windowMs },
  webhook: { limit: APP_CONFIG.rateLimit.webhook, windowMs: APP_CONFIG.rateLimit.windowMs },
  userWrite: { limit: APP_CONFIG.rateLimit.userWrite, windowMs: APP_CONFIG.rateLimit.windowMs },
  authSignIn: { limit: APP_CONFIG.rateLimit.authSignIn, windowMs: APP_CONFIG.rateLimit.windowMs },
  authSignInEmail: {
    limit: APP_CONFIG.rateLimit.authSignInEmail,
    windowMs: APP_CONFIG.rateLimit.authEmailWindowMs,
  },
  authSignUp: { limit: APP_CONFIG.rateLimit.authSignUp, windowMs: APP_CONFIG.rateLimit.windowMs },
  importPreview: {
    limit: APP_CONFIG.rateLimit.importPreview,
    windowMs: APP_CONFIG.rateLimit.importPreviewWindowMs,
  },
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

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxKeys: number = 10_000,
  ) {}

  get size(): number {
    return this.windows.size;
  }

  private evict(now: number): void {
    for (const [key, hit] of this.windows) if (hit.resetAtMs <= now) this.windows.delete(key);
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) break;
      this.windows.delete(oldest);
    }
  }

  async peek(key: string): Promise<RateLimitHit | null> {
    const current = this.windows.get(key);
    return current && current.resetAtMs > this.now() ? { ...current } : null;
  }

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const now = this.now();
    if (!this.windows.has(key) && this.windows.size >= this.maxKeys) this.evict(now);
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

const PEEK_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local ttl = redis.call('PTTL', KEYS[1])
return {count, ttl}
`;

interface EvalClient {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
}

export interface RedisRateLimitDeps {
  client?: () => Promise<EvalClient>;
  now?: () => number;
  timeoutMs?: number;
  retryAfterMs?: number;
}

export class RedisRateLimitStore implements RateLimitStore {
  private downUntil = 0;
  private readonly client: () => Promise<EvalClient>;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly retryAfterMs: number;

  constructor(deps: RedisRateLimitDeps = {}) {
    this.client = deps.client ?? (() => strictRedisClient(this.timeoutMs));
    this.now = deps.now ?? Date.now;
    this.timeoutMs = deps.timeoutMs ?? APP_CONFIG.rateLimit.redisTimeoutMs;
    this.retryAfterMs = deps.retryAfterMs ?? APP_CONFIG.rateLimit.redisRetryMs;
  }

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const [count, ttl] = await this.run(HIT_SCRIPT, key, String(windowMs));
    return { count, resetAtMs: this.now() + ttl };
  }

  async peek(key: string): Promise<RateLimitHit | null> {
    const [count, ttl] = await this.run(PEEK_SCRIPT, key);
    return count > 0 && ttl > 0 ? { count, resetAtMs: this.now() + ttl } : null;
  }

  private async run(script: string, key: string, ...args: string[]): Promise<[number, number]> {
    if (this.now() < this.downUntil) throw new Error("rate limit store is down, skipping Redis");
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("rate limit store timed out")), this.timeoutMs);
        timer.unref();
      });
      const run = async () => {
        const client = await this.client();
        return (await client.eval(script, 1, key, ...args)) as [number, number];
      };
      return await Promise.race([run(), timeout]);
    } catch (err) {
      this.downUntil = this.now() + this.retryAfterMs;
      throw err;
    } finally {
      clearTimeout(timer);
    }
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

let fallbackStore: RateLimitStore | undefined;
let degraded = false;

export function getFallbackStore(): RateLimitStore {
  fallbackStore ??= new MemoryRateLimitStore();
  return fallbackStore;
}

export function setFallbackStore(next: RateLimitStore | undefined): void {
  fallbackStore = next;
  degraded = false;
}

export async function checkRateLimit(
  req: Request,
  kind: RateLimitKind,
  rateStore: RateLimitStore = getRateLimitStore(),
  now: () => number = Date.now,
  fallback: RateLimitStore = getFallbackStore(),
  subject?: string,
): Promise<RateLimitResult> {
  const { limit, windowMs } = RATE_LIMITS[kind];
  const key = `ujc:rl:${kind}:${subject ?? clientIp(req)}`;
  let hit: RateLimitHit;
  try {
    hit = await rateStore.hit(key, windowMs);
    degraded = false;
  } catch (err) {
    if (!degraded) {
      degraded = true;
      console.error(
        "rate limit store unavailable, using a per-instance limiter until it is back:",
        (err as Error).message,
      );
    }
    hit = await fallback.hit(key, windowMs);
  }
  const { count, resetAtMs } = hit;
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAtSeconds: Math.ceil(resetAtMs / 1000),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now()) / 1000)),
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetAtSeconds),
  };
}

export async function peekRateLimit(
  req: Request,
  kind: RateLimitKind,
  rateStore: RateLimitStore = getRateLimitStore(),
  now: () => number = Date.now,
  fallback: RateLimitStore = getFallbackStore(),
  subject?: string,
): Promise<RateLimitResult> {
  const { limit, windowMs } = RATE_LIMITS[kind];
  const key = `ujc:rl:${kind}:${subject ?? clientIp(req)}`;
  let seen: RateLimitHit | null;
  try {
    seen = await rateStore.peek(key, windowMs);
  } catch {
    seen = await fallback.peek(key, windowMs);
  }
  const count = seen?.count ?? 0;
  const resetAtMs = seen?.resetAtMs ?? now() + windowMs;
  return {
    allowed: count < limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAtSeconds: Math.ceil(resetAtMs / 1000),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now()) / 1000)),
  };
}

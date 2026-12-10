import { APP_CONFIG } from "./config";
import { strictRedisClient, withTimeout, type RedisCommands } from "./queue";

export interface HostThrottle {
  acquire(host: string, minDelayMs: number): Promise<void>;
}

export type Sleep = (ms: number) => Promise<void>;
const defaultSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LocalThrottle implements HostThrottle {
  private nextSlot = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly sleep: Sleep = defaultSleep,
  ) {}

  async acquire(host: string, minDelayMs: number): Promise<void> {
    const now = this.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, slot + minDelayMs);
    if (slot > now) await this.sleep(slot - now);
  }
}

export const THROTTLE_KEY_PREFIX = "ujc:throttle:";

export const RESERVE_SLOT_SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local delay = tonumber(ARGV[1])
local nextSlot = tonumber(redis.call('GET', KEYS[1]) or '0')
local slot = math.max(now, nextSlot)
redis.call('SET', KEYS[1], slot + delay, 'PX', (slot - now) + delay + 60000)
return slot - now
`;

export interface RedisThrottleDeps {
  client: () => Promise<Pick<RedisCommands, "eval">>;
  fallback: HostThrottle;
  sleep?: Sleep;
  now?: () => number;
  log?: (msg: string) => void;
  timeoutMs?: number;
  retryAfterMs?: number;
}

export class RedisThrottle implements HostThrottle {
  private downUntil = 0;
  private warned = false;
  private readonly sleep: Sleep;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;
  private readonly timeoutMs: number;
  private readonly retryAfterMs: number;

  constructor(private readonly deps: RedisThrottleDeps) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((m) => console.warn(m));
    this.timeoutMs = deps.timeoutMs ?? APP_CONFIG.http.throttleRedisTimeoutMs;
    this.retryAfterMs = deps.retryAfterMs ?? APP_CONFIG.http.throttleRedisRetryMs;
  }

  async acquire(host: string, minDelayMs: number): Promise<void> {
    if (this.now() < this.downUntil) return this.deps.fallback.acquire(host, minDelayMs);
    let waitMs: number;
    try {
      const client = await withTimeout(this.deps.client(), this.timeoutMs, "redis connection");
      const reply = await withTimeout(
        client.eval(RESERVE_SLOT_SCRIPT, 1, `${THROTTLE_KEY_PREFIX}${host}`, minDelayMs),
        this.timeoutMs,
        "redis rate limiter",
      );
      waitMs = Number(reply);
      if (!Number.isFinite(waitMs) || waitMs < 0) throw new Error(`unexpected reply ${reply}`);
    } catch (err) {
      this.downUntil = this.now() + this.retryAfterMs;
      if (!this.warned) {
        this.warned = true;
        this.log(
          `shared rate limiter unavailable (${(err as Error).message}); using the per-process limiter until Redis is back`,
        );
      }
      return this.deps.fallback.acquire(host, minDelayMs);
    }
    if (waitMs > 0) await this.sleep(waitMs);
  }
}

let shared: HostThrottle | undefined;

export function sharedThrottle(): HostThrottle {
  shared ??= new RedisThrottle({ client: strictRedisClient, fallback: new LocalThrottle() });
  return shared;
}

export function setSharedThrottle(next: HostThrottle | undefined): void {
  shared = next;
}

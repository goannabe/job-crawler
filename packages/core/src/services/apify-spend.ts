import { APP_CONFIG } from "../config";
import { strictRedisClient, withTimeout, type RedisCommands } from "../queue";

const MICRO = 1_000_000;
const REDIS_TIMEOUT_MS = 2_000;

export const toMicro = (usd: number): number => Math.round(usd * MICRO);
export const fromMicro = (micro: number): number => micro / MICRO;

export interface SpendStore {
  get(key: string): Promise<number>;
  reserve(
    key: string,
    amountMicro: number,
    budgetMicro: number,
    ttlSeconds: number,
  ): Promise<{ ok: boolean; usedMicro: number }>;
  adjust(key: string, deltaMicro: number, ttlSeconds: number): Promise<number>;
}

const RESERVE_SCRIPT = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
local amount = tonumber(ARGV[1])
if used + amount > tonumber(ARGV[2]) then return {0, used} end
used = redis.call('INCRBY', KEYS[1], amount)
redis.call('EXPIRE', KEYS[1], ARGV[3])
return {1, used}
`;

const ADJUST_SCRIPT = `
local v = redis.call('INCRBY', KEYS[1], ARGV[1])
if v < 0 then redis.call('SET', KEYS[1], 0) v = 0 end
redis.call('EXPIRE', KEYS[1], ARGV[2])
return v
`;

export class RedisSpendStore implements SpendStore {
  constructor(private readonly client: () => Promise<RedisCommands> = strictRedisClient) {}

  private async c(): Promise<RedisCommands> {
    return withTimeout(this.client(), REDIS_TIMEOUT_MS, "redis connection");
  }

  async get(key: string): Promise<number> {
    const raw = await withTimeout((await this.c()).get(key), REDIS_TIMEOUT_MS, "redis get");
    return raw ? Number(raw) : 0;
  }

  async reserve(key: string, amountMicro: number, budgetMicro: number, ttlSeconds: number) {
    const reply = (await withTimeout(
      (await this.c()).eval(RESERVE_SCRIPT, 1, key, amountMicro, budgetMicro, ttlSeconds),
      REDIS_TIMEOUT_MS,
      "redis spend reserve",
    )) as [number, number];
    return { ok: Number(reply[0]) === 1, usedMicro: Number(reply[1]) };
  }

  async adjust(key: string, deltaMicro: number, ttlSeconds: number): Promise<number> {
    const reply = await withTimeout(
      (await this.c()).eval(ADJUST_SCRIPT, 1, key, deltaMicro, ttlSeconds),
      REDIS_TIMEOUT_MS,
      "redis spend adjust",
    );
    return Number(reply);
  }
}

export class MemorySpendStore implements SpendStore {
  readonly values = new Map<string, number>();

  async get(key: string) {
    return this.values.get(key) ?? 0;
  }

  async reserve(key: string, amountMicro: number, budgetMicro: number) {
    const used = this.values.get(key) ?? 0;
    if (used + amountMicro > budgetMicro) return { ok: false, usedMicro: used };
    this.values.set(key, used + amountMicro);
    return { ok: true, usedMicro: used + amountMicro };
  }

  async adjust(key: string, deltaMicro: number) {
    const next = Math.max(0, (this.values.get(key) ?? 0) + deltaMicro);
    this.values.set(key, next);
    return next;
  }
}

let defaultStore: SpendStore | undefined;

export function spendStore(): SpendStore {
  defaultStore ??= new RedisSpendStore();
  return defaultStore;
}

export function setSpendStore(next: SpendStore | undefined): void {
  defaultStore = next;
}

const monthParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_CONFIG.crawl.scheduleTimezone,
  year: "numeric",
  month: "2-digit",
});

export function londonMonth(now: Date): string {
  const parts = monthParts.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}`;
}

export function spendKey(month: string): string {
  return `${APP_CONFIG.apify.spendKeyPrefix}${month}`;
}

export function worstCaseUsd(
  limit: number,
  costPerResultUsd: number = APP_CONFIG.apify.costPerResultUsd,
): number {
  return limit * costPerResultUsd + APP_CONFIG.apify.costPerRunUsd;
}

export function chargeUsd(
  results: number,
  reportedUsd: number | null | undefined,
  costPerResultUsd: number = APP_CONFIG.apify.costPerResultUsd,
): number {
  const estimate = results * costPerResultUsd + APP_CONFIG.apify.costPerRunUsd;
  const reported =
    typeof reportedUsd === "number" && Number.isFinite(reportedUsd) && reportedUsd > 0
      ? reportedUsd
      : 0;
  return Math.max(reported, estimate);
}

export interface SpendReservation {
  key: string;
  reservedMicro: number;
}

export type BudgetDecision =
  | { allowed: true; reservation: SpendReservation }
  | {
      allowed: false;
      usedUsd: number;
      worstCaseUsd: number;
      budgetUsd: number;
      month: string;
    };

export async function reserveApifyBudget(opts: {
  limit: number;
  costPerResultUsd?: number;
  store?: SpendStore;
  now?: Date;
}): Promise<BudgetDecision> {
  const store = opts.store ?? spendStore();
  const month = londonMonth(opts.now ?? new Date());
  const key = spendKey(month);
  const worst = worstCaseUsd(opts.limit, opts.costPerResultUsd);
  const reservedMicro = toMicro(worst);
  const res = await store.reserve(
    key,
    reservedMicro,
    toMicro(APP_CONFIG.apify.monthlyBudgetUsd),
    APP_CONFIG.apify.spendKeyTtlSeconds,
  );
  if (res.ok) return { allowed: true, reservation: { key, reservedMicro } };
  return {
    allowed: false,
    usedUsd: fromMicro(res.usedMicro),
    worstCaseUsd: worst,
    budgetUsd: APP_CONFIG.apify.monthlyBudgetUsd,
    month,
  };
}

export async function settleApifySpend(
  reservation: SpendReservation,
  actualUsd: number,
  store: SpendStore = spendStore(),
): Promise<void> {
  await store.adjust(
    reservation.key,
    toMicro(actualUsd) - reservation.reservedMicro,
    APP_CONFIG.apify.spendKeyTtlSeconds,
  );
}

export interface ApifySpend {
  usedUsd: number | null;
  budgetUsd: number;
  month: string;
}

export async function getApifySpend(
  store: SpendStore = spendStore(),
  now: Date = new Date(),
): Promise<ApifySpend> {
  const month = londonMonth(now);
  const budgetUsd = APP_CONFIG.apify.monthlyBudgetUsd;
  try {
    return { usedUsd: fromMicro(await store.get(spendKey(month))), budgetUsd, month };
  } catch {
    return { usedUsd: null, budgetUsd, month };
  }
}

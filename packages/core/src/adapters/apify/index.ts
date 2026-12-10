import { z } from "zod";
import { APP_CONFIG } from "../../config";
import { env as readEnv } from "../../env";
import {
  chargeUsd,
  reserveApifyBudget,
  settleApifySpend,
  spendStore,
  worstCaseUsd,
  type SpendStore,
} from "../../services/apify-spend";
import type { RawRecord } from "../../types";
import type { SourceAdapter } from "../types";
import { apifyStatus, APIFY_PROFILES, type ApifyProfile, type DatePostedWindow } from "./profiles";

export * from "./profiles";

const configSchema = z.object({});
type Config = z.infer<typeof configSchema>;

const PROFILE_MARKER = "_profile";
const GENERIC_PERSONAL_KEY =
  /poster|recruiter|hiring.?manager|contact|e-?mail|phone|author|avatar/i;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

export function datePostedWindow(lastCrawledAt: Date | null, now: Date): DatePostedWindow {
  if (!lastCrawledAt) return "pastMonth";
  const age = now.getTime() - lastCrawledAt.getTime();
  if (age <= APP_CONFIG.apify.window.past24HoursMaxMs) return "past24Hours";
  if (age <= APP_CONFIG.apify.window.pastWeekMaxMs) return "pastWeek";
  return "pastMonth";
}

function stripPersonal(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.map((v) => stripPersonal(v, depth + 1));
  if (value && typeof value === "object" && depth < 4) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !GENERIC_PERSONAL_KEY.test(k))
        .map(([k, v]) => [k, stripPersonal(v, depth + 1)]),
    );
  }
  return value;
}

export function sanitizeItem(item: unknown, profile: ApifyProfile): Record<string, unknown> | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const source = item as Record<string, unknown>;
  const personal = new Set(profile.personalFields);
  const kept: Record<string, unknown> = {};
  for (const key of profile.keptFields) {
    if (key in source && !personal.has(key)) kept[key] = source[key];
  }
  const clean = stripPersonal(kept) as Record<string, unknown>;
  clean[PROFILE_MARKER] = profile.id;
  return clean;
}

export class ApifyApiError extends Error {
  constructor(
    public readonly operation: string,
    public readonly status: number,
    body: string,
  ) {
    super(`Apify API ${status} while ${operation}${body ? `: ${body.slice(0, 200)}` : ""}`);
    this.name = "ApifyApiError";
  }
}

interface ApifyRun {
  id: string;
  status: string;
  defaultDatasetId?: string;
  usageTotalUsd?: number;
}

export interface ApifyDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  store?: () => SpendStore;
  profiles?: ApifyProfile[];
}

const actorPath = (id: string) => encodeURIComponent(id.trim().replace("/", "~"));

export function createApifyAdapter(deps: ApifyDeps = {}): SourceAdapter<Config> {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => new Date());
  const profiles = deps.profiles ?? APIFY_PROFILES;
  const base = APP_CONFIG.apify.apiBase;

  async function call<T>(
    token: string,
    operation: string,
    path: string,
    init: { method?: string; body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    const res = await doFetch(`${base}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? APP_CONFIG.http.timeoutMs),
    });
    if (!res.ok) throw new ApifyApiError(operation, res.status, await res.text().catch(() => ""));
    return (await res.json()) as T;
  }

  async function poll(token: string, runId: string): Promise<ApifyRun> {
    for (let attempt = 0; ; attempt++) {
      try {
        return (
          await call<{ data: ApifyRun }>(
            token,
            "waiting for the run",
            `/actor-runs/${encodeURIComponent(runId)}?waitForFinish=${APP_CONFIG.apify.waitSliceSeconds}`,
            { timeoutMs: (APP_CONFIG.apify.waitSliceSeconds + 15) * 1000 },
          )
        ).data;
      } catch (err) {
        const transient =
          !(err instanceof ApifyApiError) || err.status >= 500 || err.status === 429;
        if (!transient || attempt >= APP_CONFIG.apify.pollRetries) throw err;
        await sleep(APP_CONFIG.apify.pollRetryBackoffMs * 2 ** attempt);
      }
    }
  }

  async function executeRun(opts: {
    token: string;
    actorId: string;
    input: Record<string, unknown>;
    limit: number;
    maxChargeUsd: number;
    costPerResultUsd: number;
  }): Promise<{ items: unknown[]; chargeUsd: number }> {
    const { token, limit } = opts;
    const startedAt = now().getTime();
    const query = new URLSearchParams({
      maxItems: String(limit),
      maxTotalChargeUsd: opts.maxChargeUsd.toFixed(4),
      memory: String(APP_CONFIG.apify.startMemoryMbytes),
      timeout: String(APP_CONFIG.apify.maxRunSeconds),
    });
    const started = await call<{ data: ApifyRun }>(
      token,
      "starting the run",
      `/acts/${actorPath(opts.actorId)}/runs?${query}`,
      { method: "POST", body: opts.input },
    );
    let run = started.data;
    try {
      while (!TERMINAL.has(run.status)) {
        if (now().getTime() - startedAt > APP_CONFIG.apify.maxRunSeconds * 1000)
          throw new Error(`Apify run ${run.id} did not finish in time`);
        await sleep(APP_CONFIG.apify.pollIntervalMs);
        run = await poll(token, run.id);
      }
      if (run.status !== "SUCCEEDED") throw new Error(`Apify run ${run.id} ${run.status}`);
      if (!run.defaultDatasetId) throw new Error(`Apify run ${run.id} has no dataset`);
      const items = await call<unknown[]>(
        token,
        "reading the dataset",
        `/datasets/${encodeURIComponent(run.defaultDatasetId)}/items?format=json&clean=true&limit=${limit}`,
        { timeoutMs: APP_CONFIG.apify.datasetTimeoutMs },
      );
      return {
        items,
        chargeUsd: chargeUsd(items.length, run.usageTotalUsd, opts.costPerResultUsd),
      };
    } catch (err) {
      const reported = run.usageTotalUsd;
      const charge = Math.max(
        typeof reported === "number" && Number.isFinite(reported) ? reported : 0,
        opts.maxChargeUsd,
      );
      if (!TERMINAL.has(run.status))
        await call(token, "aborting the run", `/actor-runs/${encodeURIComponent(run.id)}/abort`, {
          method: "POST",
        }).catch(() => undefined);
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        chargeUsd: charge,
      });
    }
  }

  return {
    type: "apify",
    label: "Apify",
    description:
      "Paid job-listing actor run through the Apify API. Needs APIFY_TOKEN and APIFY_ACTOR_ID, and is guarded by a monthly credit budget.",
    requiredEnv: ["APIFY_TOKEN", "APIFY_ACTOR_ID"],
    ukBoard: false,
    configSchema,
    exampleConfig: {},

    notConfiguredReason(env) {
      const status = apifyStatus(env, profiles);
      return status.configured ? null : status.reason;
    },

    async *crawl(_config, ctx) {
      const status = apifyStatus(ctx.env, profiles);
      if (!status.configured) {
        ctx.skipRun(status.reason);
        return;
      }
      const { profile } = status;
      const token = ctx.env.APIFY_TOKEN!;
      const limit = Math.min(ctx.budget, APP_CONFIG.crawl.dailyMaxPerProviderCeiling);
      const costPerResultUsd = profile.costPerResultUsd ?? APP_CONFIG.apify.costPerResultUsd;
      const store = (deps.store ?? spendStore)();

      let decision;
      try {
        decision = await reserveApifyBudget({ limit, costPerResultUsd, store, now: now() });
      } catch (err) {
        ctx.skipRun(
          `Apify credit guard unavailable (${(err as Error).message}); run not started to protect the budget`,
        );
        return;
      }
      if (!decision.allowed) {
        ctx.skipRun(
          `Apify monthly credit guard: $${decision.usedUsd.toFixed(2)} used of $${decision.budgetUsd.toFixed(2)} in ${decision.month}, and this run could cost up to $${decision.worstCaseUsd.toFixed(3)}. Run not started.`,
        );
        return;
      }

      const input = profile.buildInput({
        keywords: ctx.settings.search.keywords,
        location: ctx.settings.search.location ?? "United Kingdom",
        datePostedWindow: datePostedWindow(ctx.lastCrawledAt, now()),
        limit,
      });

      let charge = 0;
      let items: unknown[];
      try {
        const result = await executeRun({
          token,
          actorId: ctx.env.APIFY_ACTOR_ID!,
          input,
          limit,
          maxChargeUsd: worstCaseUsd(limit, costPerResultUsd),
          costPerResultUsd,
        });
        items = result.items;
        charge = result.chargeUsd;
      } catch (err) {
        const reported = (err as { chargeUsd?: number }).chargeUsd;
        const rejectedAtStart =
          err instanceof ApifyApiError && err.operation === "starting the run";
        charge = reported ?? (rejectedAtStart ? 0 : worstCaseUsd(limit, costPerResultUsd));
        throw err;
      } finally {
        await settleApifySpend(decision.reservation, charge, store).catch((e: Error) =>
          ctx.log(`apify: could not record spend: ${e.message}`),
        );
      }

      ctx.log(`apify: run returned ${items.length} results, charged about $${charge.toFixed(4)}`);
      const records: RawRecord[] = [];
      for (const item of items) {
        const payload = sanitizeItem(item, profile);
        const id = payload?.id;
        if (payload && (typeof id === "string" || typeof id === "number"))
          records.push({ sourceJobId: String(id), payload });
      }
      if (records.length) yield records;
    },

    toDraft(payload) {
      const marker = (payload as Record<string, unknown> | null)?.[PROFILE_MARKER];
      const profile =
        profiles.find((p) => p.id === marker) ??
        (() => {
          const s = apifyStatus(readEnv(), profiles);
          return s.configured ? s.profile : null;
        })();
      return profile ? profile.toDraft(payload) : null;
    },
  };
}

export const apifyAdapter = createApifyAdapter();

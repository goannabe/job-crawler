"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { SOURCE_TYPES, type SourceType } from "@ujc/core/types";
import { apiFetch, type ApiFailure } from "@/lib/api-client";
import { SOURCE_LABEL } from "@/lib/format";

interface Settings {
  search: {
    keywords: string;
    location: string | null;
    distanceMiles: number | null;
    postedWithinDays: number | null;
  };
  limits: { dailyMaxPerProvider: Record<SourceType, number> };
  usage: Record<SourceType, { usedToday: number; limit: number; remaining: number }>;
  fixed: { dailyMaxPerProviderCeiling: number };
  schedule: { enabled: boolean; cron: string; timezone: string };
  providers: Record<SourceType, boolean>;
  apifyConfigured: boolean;
  apifySpend: { usedUsd: number | null; budgetUsd: number; month: string };
  crawlRunner: "queue" | "github";
  workflowSchedule: { cron: string; timezone: string; file: string } | null;
}

const toNumberOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

function describe(error: ApiFailure): string {
  if (error.status === 429)
    return `Too many requests. Try again in ${error.retryAfter ?? "a few"}s.`;
  const details = error.details?.map((d) => `${d.path || "body"}: ${d.message}`).join("; ");
  return details ? `${error.message} (${details})` : error.message;
}

export function CrawlSettingsForm() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<Settings["schedule"] | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "crawl" | null>(null);

  const rejectAccess = useCallback((error: ApiFailure) => {
    if (error.status === 401 || error.status === 403) {
      setSettings(null);
      setSaved(null);
      setBlocked(
        error.status === 401
          ? "Your session has expired. Sign in again to manage crawl settings."
          : "Crawl settings need an admin account.",
      );
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Settings>("/api/v1/crawl/settings").then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setSettings(res.body);
        setSaved(res.body.schedule);
      } else if (!rejectAccess(res.error)) setMessage({ tone: "error", text: describe(res.error) });
    });
    return () => {
      cancelled = true;
    };
  }, [rejectAccess]);

  if (blocked)
    return (
      <p role="alert" className="text-sm text-red-600">
        {blocked}{" "}
        <a href="/sign-in?returnTo=%2Fsources" className="font-medium underline">
          Sign in
        </a>
      </p>
    );
  if (!settings)
    return <p className="text-sm text-gray-500">{message?.text ?? "Loading settings…"}</p>;

  const patch = (fn: (s: Settings) => Settings) => setSettings((s) => (s ? fn(s) : s));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setBusy("save");
    setMessage(null);
    const scheduleChanged =
      settings.crawlRunner !== "github" &&
      (!saved ||
        saved.enabled !== settings.schedule.enabled ||
        saved.cron !== settings.schedule.cron);
    const res = await apiFetch<Settings & { scheduleSync: "ok" | "pending" }>(
      "/api/v1/crawl/settings",
      {
        method: "PATCH",
        body: {
          search: {
            keywords: settings.search.keywords,
            location: settings.search.location,
            distanceMiles: settings.search.distanceMiles,
            postedWithinDays: settings.search.postedWithinDays,
          },
          limits: settings.limits,
          ...(scheduleChanged
            ? { schedule: { enabled: settings.schedule.enabled, cron: settings.schedule.cron } }
            : {}),
          providers: settings.providers,
        },
      },
    );
    setBusy(null);
    if (res.ok) {
      setSettings(res.body);
      if (res.body.scheduleSync === "ok") setSaved(res.body.schedule);
      setMessage(
        res.body.scheduleSync === "pending"
          ? {
              tone: "error",
              text: "Settings saved, but the schedule could not be applied yet (Redis unreachable). Save again once it is back, or restart the worker.",
            }
          : { tone: "ok", text: "Settings saved. The next crawl will use them." },
      );
    } else if (!rejectAccess(res.error)) setMessage({ tone: "error", text: describe(res.error) });
  }

  async function crawlNow() {
    setBusy("crawl");
    setMessage(null);
    const res = await apiFetch<{
      runner: "queue" | "github";
      message: string;
      runIds: number[];
      skipped: { provider: SourceType; reason: string }[];
    }>("/api/v1/crawl/run", { method: "POST" });
    setBusy(null);
    if (res.ok) {
      const names = res.body.skipped.map((k) => SOURCE_LABEL[k.provider]).join(", ");
      if (res.body.runner === "github")
        setMessage({
          tone: "ok",
          text:
            res.body.skipped.length === 0
              ? res.body.message
              : `${res.body.message} Skipped, daily limit reached: ${names}. Limits reset at 00:00.`,
        });
      else if (res.body.skipped.length === 0) router.push("/runs");
      else
        setMessage({
          tone: "error",
          text: `Queued ${res.body.runIds.length} crawl(s). Skipped, daily limit reached: ${names}. Limits reset at 00:00.`,
        });
    } else if (!rejectAccess(res.error)) setMessage({ tone: "error", text: describe(res.error) });
  }

  const label = "block text-sm font-medium text-gray-700";

  return (
    <form onSubmit={save} className="card space-y-6 p-5">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-gray-900">
          Search filter (Reed and Apify)
        </legend>
        <label className={`${label} sm:col-span-2`}>
          Keywords
          <input
            className="input mt-1"
            value={settings.search.keywords}
            onChange={(e) =>
              patch((s) => ({ ...s, search: { ...s.search, keywords: e.target.value } }))
            }
          />
        </label>
        <label className={label}>
          Location
          <input
            className="input mt-1"
            value={settings.search.location ?? ""}
            placeholder="Anywhere in the UK"
            aria-describedby="location-hint"
            onChange={(e) =>
              patch((s) => ({ ...s, search: { ...s.search, location: e.target.value || null } }))
            }
          />
          <span id="location-hint" className="mt-1 block text-xs font-normal text-gray-500">
            UK only. Leave blank for the whole UK.
          </span>
        </label>
        <label className={label}>
          Distance (miles)
          <input
            className="input mt-1"
            type="number"
            min={1}
            max={200}
            value={settings.search.distanceMiles ?? ""}
            onChange={(e) =>
              patch((s) => ({
                ...s,
                search: { ...s.search, distanceMiles: toNumberOrNull(e.target.value) },
              }))
            }
          />
        </label>
        <label className={label}>
          Posted within (days)
          <input
            className="input mt-1"
            type="number"
            min={1}
            max={365}
            value={settings.search.postedWithinDays ?? ""}
            onChange={(e) =>
              patch((s) => ({
                ...s,
                search: { ...s.search, postedWithinDays: toNumberOrNull(e.target.value) },
              }))
            }
          />
        </label>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-gray-900">Providers</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {SOURCE_TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                disabled={
                  type === "apify" && !settings.apifyConfigured && !settings.providers.apify
                }
                checked={settings.providers[type]}
                onChange={(e) =>
                  patch((s) => ({ ...s, providers: { ...s.providers, [type]: e.target.checked } }))
                }
              />
              {SOURCE_LABEL[type]}
              {type === "apify" && !settings.apifyConfigured && (
                <span className="text-xs text-gray-500">(not configured)</span>
              )}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500">
          Reed and Apify use the search filter. Greenhouse, Lever and JSON-LD crawl their fixed
          company boards and are just switched on or off. Apify is a paid source and needs{" "}
          <code>APIFY_TOKEN</code>, <code>APIFY_ACTOR_ID</code>
          {settings.crawlRunner === "github" ? (
            <>
              {" "}
              and <code>REDIS_URL</code> in the GitHub Actions <code>production</code> secrets.
            </>
          ) : (
            <> on the server.</>
          )}
        </p>
        <p className="text-xs text-gray-700" data-testid="apify-spend">
          {settings.apifySpend.usedUsd === null
            ? `Apify: usage unavailable (Redis unreachable), budget $${settings.apifySpend.budgetUsd.toFixed(2)} per month`
            : `Apify: $${settings.apifySpend.usedUsd.toFixed(2)} of $${settings.apifySpend.budgetUsd.toFixed(2)} used this month`}
        </p>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-gray-900">Max jobs per day</legend>
        {SOURCE_TYPES.map((type) => (
          <div key={type} className="flex flex-wrap items-center gap-3 text-sm text-gray-700">
            <label htmlFor={`daily-${type}`} className="w-32 font-medium">
              {SOURCE_LABEL[type]}
            </label>
            <input
              id={`daily-${type}`}
              className="input w-28"
              type="number"
              min={1}
              disabled={type === "apify" && !settings.apifyConfigured}
              max={settings.fixed.dailyMaxPerProviderCeiling}
              value={settings.limits.dailyMaxPerProvider[type]}
              onChange={(e) =>
                patch((s) => ({
                  ...s,
                  limits: {
                    dailyMaxPerProvider: {
                      ...s.limits.dailyMaxPerProvider,
                      [type]: Number(e.target.value),
                    },
                  },
                }))
              }
            />
            <span className="text-xs text-gray-500">
              {settings.usage[type].usedToday.toLocaleString()} /{" "}
              {settings.usage[type].limit.toLocaleString()} used today · resets 00:00
            </span>
          </div>
        ))}
        <p className="text-xs text-gray-500">
          Shared by all boards of a provider. Maximum{" "}
          {settings.fixed.dailyMaxPerProviderCeiling.toLocaleString()} per provider. Resets at
          midnight {settings.schedule.timezone} time.
        </p>
      </fieldset>

      {settings.crawlRunner === "github" && settings.workflowSchedule ? (
        <fieldset className="space-y-2" data-testid="workflow-schedule">
          <legend className="mb-2 text-sm font-semibold text-gray-900">Schedule</legend>
          <p className="text-sm text-gray-700">
            Crawls run on GitHub Actions at <code>{settings.workflowSchedule.cron}</code> (
            {settings.workflowSchedule.timezone}).
          </p>
          <p className="text-xs text-gray-500">
            Read-only here. The schedule is changed in <code>{settings.workflowSchedule.file}</code>
            .
          </p>
        </fieldset>
      ) : (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold text-gray-900">Schedule</legend>
          <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={settings.schedule.enabled}
              onChange={(e) =>
                patch((s) => ({ ...s, schedule: { ...s.schedule, enabled: e.target.checked } }))
              }
            />
            Crawl automatically
          </label>
          <label className={label}>
            Cron ({settings.schedule.timezone})
            <input
              className="input mt-1 font-mono"
              value={settings.schedule.cron}
              onChange={(e) =>
                patch((s) => ({ ...s, schedule: { ...s.schedule, cron: e.target.value } }))
              }
            />
          </label>
          <p className="self-end text-xs text-gray-500">
            Five fields with one fixed minute (at most hourly). Default <code>0 6 * * 1,4</code> is
            06:00 on Mondays and Thursdays.
          </p>
        </fieldset>
      )}

      {message && (
        <p
          role="status"
          className={`text-sm ${message.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}
        >
          {message.text}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
        <span className="text-xs text-gray-500">Changes apply to the next crawl.</span>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-secondary" disabled={busy !== null}>
            {busy === "save" ? "Saving…" : "Save settings"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== null}
            onClick={crawlNow}
          >
            {busy === "crawl" ? "Queuing…" : "Crawl now"}
          </button>
        </div>
      </div>
    </form>
  );
}

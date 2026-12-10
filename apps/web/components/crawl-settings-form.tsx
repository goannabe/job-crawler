"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { SOURCE_TYPES, type SourceType } from "@ujc/core/types";
import { adminFetch, useAdminToken, type ApiFailure } from "@/lib/admin-client";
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
}

const toNumberOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

function describe(error: ApiFailure): string {
  if (error.status === 429)
    return `Too many requests. Try again in ${error.retryAfter ?? "a few"}s.`;
  const details = error.details?.map((d) => `${d.path || "body"}: ${d.message}`).join("; ");
  return details ? `${error.message} (${details})` : error.message;
}

function TokenPrompt({ onSave, notice }: { onSave: (token: string) => void; notice?: string }) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSave(value.trim());
      }}
      className="card flex flex-wrap items-end gap-3 p-5"
    >
      <label className="min-w-64 flex-1 text-sm font-medium text-gray-700">
        Admin token
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="ADMIN_API_TOKEN"
          className="input mt-1"
        />
      </label>
      <button type="submit" className="btn btn-primary">
        Unlock
      </button>
      <p className="w-full text-xs text-gray-500">
        {notice ??
          "Crawl settings are admin-only. The token is kept in this tab's session storage only."}
      </p>
    </form>
  );
}

export function CrawlSettingsForm() {
  const router = useRouter();
  const [token, setToken] = useAdminToken();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<Settings["schedule"] | null>(null);
  const [notice, setNotice] = useState<string | undefined>();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "crawl" | null>(null);

  const rejectToken = useCallback(
    (error: ApiFailure) => {
      if (error.status === 401 || error.status === 403) {
        setToken(null);
        setSettings(null);
        setSaved(null);
        setNotice(describe(error));
        return true;
      }
      return false;
    },
    [setToken],
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    adminFetch<Settings>(token, "/api/v1/crawl/settings").then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setSettings(res.body);
        setSaved(res.body.schedule);
      } else if (!rejectToken(res.error)) setMessage({ tone: "error", text: describe(res.error) });
    });
    return () => {
      cancelled = true;
    };
  }, [token, rejectToken]);

  if (!token) {
    return (
      <TokenPrompt
        notice={notice}
        onSave={(t) => {
          setNotice(undefined);
          setToken(t);
        }}
      />
    );
  }
  if (!settings)
    return <p className="text-sm text-gray-500">{message?.text ?? "Loading settings…"}</p>;

  const patch = (fn: (s: Settings) => Settings) => setSettings((s) => (s ? fn(s) : s));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token || !settings) return;
    setBusy("save");
    setMessage(null);
    const scheduleChanged =
      !saved ||
      saved.enabled !== settings.schedule.enabled ||
      saved.cron !== settings.schedule.cron;
    const res = await adminFetch<Settings & { scheduleSync: "ok" | "pending" }>(
      token,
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
    } else if (!rejectToken(res.error)) setMessage({ tone: "error", text: describe(res.error) });
  }

  async function crawlNow() {
    if (!token) return;
    setBusy("crawl");
    setMessage(null);
    const res = await adminFetch<{
      runIds: number[];
      skipped: { provider: SourceType; reason: string }[];
    }>(token, "/api/v1/crawl/run", { method: "POST" });
    setBusy(null);
    if (res.ok) {
      if (res.body.skipped.length === 0) router.push("/runs");
      else {
        const names = res.body.skipped.map((k) => SOURCE_LABEL[k.provider]).join(", ");
        setMessage({
          tone: "error",
          text: `Queued ${res.body.runIds.length} crawl(s). Skipped, daily limit reached: ${names}. Limits reset at 00:00.`,
        });
      }
    } else if (!rejectToken(res.error)) setMessage({ tone: "error", text: describe(res.error) });
  }

  const label = "block text-sm font-medium text-gray-700";

  return (
    <form onSubmit={save} className="card space-y-6 p-5">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-gray-900">Search filter (Reed)</legend>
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
                checked={settings.providers[type]}
                onChange={(e) =>
                  patch((s) => ({ ...s, providers: { ...s.providers, [type]: e.target.checked } }))
                }
              />
              {SOURCE_LABEL[type]}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500">
          Only Reed uses the search filter. Greenhouse, Lever and JSON-LD crawl their fixed company
          boards and are just switched on or off.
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

      {message && (
        <p
          role="status"
          className={`text-sm ${message.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}
        >
          {message.text}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
        <button
          type="button"
          className="text-xs text-gray-500 underline"
          onClick={() => setToken(null)}
        >
          Forget admin token
        </button>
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

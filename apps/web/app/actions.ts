"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { SOURCE_TYPES, type SourceType } from "@ujc/core";
import { getAdapter } from "@ujc/core/adapters";
import { getDb, sources } from "@ujc/core/db";
import { enqueueAllEnabled, enqueueCrawl } from "@ujc/core/pipeline";

export async function crawlSource(formData: FormData) {
  const id = Number(formData.get("sourceId"));
  if (!Number.isInteger(id)) return;
  await enqueueCrawl(id, "manual");
  revalidatePath("/sources");
  redirect("/runs");
}

export async function crawlAll() {
  await enqueueAllEnabled("manual");
  redirect("/runs");
}

export async function toggleSource(formData: FormData) {
  const id = Number(formData.get("sourceId"));
  const enabled = formData.get("enabled") === "true";
  await getDb().update(sources).set({ enabled }).where(eq(sources.id, id));
  revalidatePath("/sources");
}

export async function deleteSource(formData: FormData) {
  const id = Number(formData.get("sourceId"));
  await getDb().delete(sources).where(eq(sources.id, id));
  revalidatePath("/sources");
  revalidatePath("/");
}

export interface AddSourceState {
  error?: string;
  ok?: boolean;
}

export async function addSource(
  _prev: AddSourceState,
  formData: FormData,
): Promise<AddSourceState> {
  const type = String(formData.get("type") ?? "") as SourceType;
  const name = String(formData.get("name") ?? "").trim();
  const key = String(formData.get("key") ?? "")
    .trim()
    .toLowerCase();
  const rawConfig = String(formData.get("config") ?? "{}");

  if (!SOURCE_TYPES.includes(type)) return { error: "Pick a source type." };
  if (!name) return { error: "Name is required." };
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(key))
    return { error: "Key must be lowercase letters, numbers and dashes (e.g. greenhouse-acme)." };

  let config: unknown;
  try {
    config = JSON.parse(rawConfig);
  } catch {
    return { error: "Config is not valid JSON." };
  }
  const parsed = getAdapter(type).configSchema.safeParse(config);
  if (!parsed.success) {
    return {
      error: `Config invalid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "config"}: ${i.message}`).join("; ")}`,
    };
  }

  const inserted = await getDb()
    .insert(sources)
    .values({ key, name, type, config: parsed.data as Record<string, unknown> })
    .onConflictDoNothing({ target: sources.key })
    .returning({ id: sources.id });
  if (!inserted.length) return { error: `A source with key "${key}" already exists.` };

  revalidatePath("/sources");
  return { ok: true };
}

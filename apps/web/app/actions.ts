"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SOURCE_TYPES, type SourceType } from "@ujc/core";
import { getAdapter } from "@ujc/core/adapters";
import { getDb, type Prisma } from "@ujc/core/db";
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
  await getDb().source.updateMany({ where: { id }, data: { enabled } });
  revalidatePath("/sources");
}

export async function deleteSource(formData: FormData) {
  const id = Number(formData.get("sourceId"));
  await getDb().source.deleteMany({ where: { id } });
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

  const { count } = await getDb().source.createMany({
    data: [{ key, name, type, config: parsed.data as Prisma.InputJsonObject }],
    skipDuplicates: true,
  });
  if (!count) return { error: `A source with key "${key}" already exists.` };

  revalidatePath("/sources");
  return { ok: true };
}

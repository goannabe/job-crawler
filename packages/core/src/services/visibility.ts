import { z } from "zod";
import { getDb, Prisma } from "../db";
import { NotFoundError } from "../errors";
import { SOURCE_TYPES, type SourceType } from "../types";

export const sourceKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "Not a valid source key");

export const sourceVisibilityPatchSchema = z.strictObject({
  publicVisible: z.boolean(),
});

export type SourceVisibilityPatch = z.infer<typeof sourceVisibilityPatchSchema>;

export interface ViewerScope {
  includeHidden?: boolean;
}

export const PUBLIC_SCOPE: ViewerScope = Object.freeze({ includeHidden: false });

export const ADMIN_SCOPE: ViewerScope = Object.freeze({ includeHidden: true });

export function scopeFor(role: string | null | undefined): ViewerScope {
  return role === "admin" ? ADMIN_SCOPE : PUBLIC_SCOPE;
}

export function seesHidden(scope: ViewerScope | undefined): boolean {
  return scope?.includeHidden === true;
}

const SQL_ALIAS_RE = /^[a-z][a-z0-9_]*$/;

export function visibleSourceSql(alias: string, scope: ViewerScope | undefined): Prisma.Sql {
  if (!SQL_ALIAS_RE.test(alias)) throw new Error(`Invalid SQL alias: ${alias}`);
  if (seesHidden(scope)) return Prisma.empty;
  return Prisma.sql`AND ${Prisma.raw(`${alias}.public_visible`)}`;
}

export function visibleSourceWhere(scope: ViewerScope | undefined): { publicVisible?: true } {
  return seesHidden(scope) ? {} : { publicVisible: true };
}

export async function listSourceFilterOptions(scope?: ViewerScope): Promise<SourceType[]> {
  if (seesHidden(scope)) return [...SOURCE_TYPES];
  const rows = await getDb().source.findMany({
    where: { publicVisible: true },
    distinct: ["type"],
    select: { type: true },
  });
  const present = new Set(rows.map((r) => r.type));
  return SOURCE_TYPES.filter((t) => present.has(t));
}

export async function setSourceVisibility(
  key: string,
  publicVisible: boolean,
): Promise<{ key: string; publicVisible: boolean }> {
  const result = await getDb().source.updateMany({ where: { key }, data: { publicVisible } });
  if (result.count === 0) throw new NotFoundError(`No source with key ${key}`, "source_not_found");
  return { key, publicVisible };
}

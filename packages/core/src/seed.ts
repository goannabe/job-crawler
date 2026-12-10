import { getDb, Prisma, type PrismaClient } from "./db";
import { SEED_SOURCES } from "./seed-data";

export async function seedSources(db: PrismaClient = getDb()): Promise<string[]> {
  const inserted = await db.source.createManyAndReturn({
    data: SEED_SOURCES.map((s) => ({ ...s, config: s.config as Prisma.InputJsonObject })),
    skipDuplicates: true,
    select: { key: true },
  });
  return inserted.map((s) => s.key);
}

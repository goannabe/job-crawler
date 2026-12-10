import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../env";
import { PrismaClient } from "../generated/prisma/client";

export { Prisma, PrismaClient } from "../generated/prisma/client";
export type {
  CrawlRun,
  CrawlSettings,
  Job,
  Payment,
  JobCluster,
  RawJob,
  SavedJob,
  Source,
  StripeEvent,
  Subscription,
} from "../generated/prisma/client";

const g = globalThis as unknown as { __ujcPrisma?: PrismaClient };

export function getDb(): PrismaClient {
  g.__ujcPrisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: env().DATABASE_URL, max: 10 }),
  });
  return g.__ujcPrisma;
}

export async function closeDb(): Promise<void> {
  const client = g.__ujcPrisma;
  g.__ujcPrisma = undefined;
  await client?.$disconnect();
}

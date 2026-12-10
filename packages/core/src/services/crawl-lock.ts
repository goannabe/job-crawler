import { getDb, type Prisma } from "../db";

const CRAWL_START_LOCK = 7422;

export async function withCrawlStartLock<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return getDb().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRAWL_START_LOCK}::int, 0::int)`;
      return fn(tx);
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
}

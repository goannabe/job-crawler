import { env } from "../env";
import { closeDb, getDb, type Prisma } from "../db";
import { processRawBatch } from "../pipeline";
import { assertTestUrl } from "./test-db";

export function db() {
  assertTestUrl(process.env.DATABASE_URL ?? "");
  return getDb();
}

export async function resetDb(): Promise<void> {
  await db().$executeRaw`
    TRUNCATE TABLE raw_jobs, jobs, crawl_runs, job_clusters, sources, crawl_settings RESTART IDENTITY CASCADE`;
}

export async function disconnect(): Promise<void> {
  await closeDb();
}

export function staleDate(): Date {
  return new Date(Date.now() - (env().JOB_FRESHNESS_DAYS + 1) * 86_400_000);
}

export const silent = () => {};

export const ghPayload = (over: Record<string, unknown> = {}) => ({
  id: 1001,
  title: "Senior Backend Engineer",
  absolute_url: "https://boards.example/acme/1001",
  location: { name: "London, UK" },
  departments: [{ name: "Engineering" }],
  content: "<p>Build services in TypeScript.</p>",
  first_published: "2026-12-01T09:00:00Z",
  ...over,
});

export const leverPayload = (over: Record<string, unknown> = {}) => ({
  id: "lever-aaa",
  text: "Senior Backend Engineer",
  hostedUrl: "https://jobs.example/acme/lever-aaa",
  country: "GB",
  createdAt: Date.parse("2026-12-02T09:00:00Z"),
  workplaceType: "hybrid",
  categories: { location: "London", commitment: "Full-time", team: "Engineering" },
  descriptionPlain:
    "Build services in TypeScript. You will own APIs, data pipelines and on-call rotations across the platform team.",
  salaryRange: { min: 70000, max: 90000, currency: "GBP", interval: "per-year-salary" },
  ...over,
});

export async function createSource(
  key: string,
  type: "greenhouse" | "lever" | "reed" | "jsonld",
  config: Record<string, unknown>,
) {
  return db().source.create({
    data: { key, name: key, type, config: config as Prisma.InputJsonObject },
  });
}

export async function addRaw(
  sourceId: number,
  sourceJobId: string,
  payload: unknown,
  contentHash = `hash-${sourceJobId}`,
  fetchedAt?: Date,
) {
  const row = await db().rawJob.create({
    data: {
      sourceId,
      sourceJobId,
      contentHash,
      payload: payload as Prisma.InputJsonValue,
      ...(fetchedAt ? { fetchedAt } : {}),
    },
  });
  return Number(row.id);
}

export async function seedFixtureJobs() {
  const acmeGh = await createSource("greenhouse-acme", "greenhouse", {
    boardToken: "acme",
    companyName: "Acme",
  });
  const acmeLever = await createSource("lever-acme", "lever", {
    site: "acme",
    companyName: "Acme",
  });
  const beta = await createSource("greenhouse-beta", "greenhouse", {
    boardToken: "beta",
    companyName: "Beta Ltd",
  });

  const ids = [
    await addRaw(acmeGh.id, "1001", ghPayload()),
    await addRaw(acmeLever.id, "lever-aaa", leverPayload()),
    await addRaw(
      beta.id,
      "2001",
      ghPayload({
        id: 2001,
        title: "Frontend Developer",
        absolute_url: "https://boards.example/beta/2001",
        location: { name: "Manchester, UK" },
        departments: [{ name: "Product" }],
        content: "<p>Build React interfaces for our customers.</p>",
        first_published: "2026-11-20T09:00:00Z",
      }),
    ),
    await addRaw(
      beta.id,
      "2002",
      ghPayload({
        id: 2002,
        title: "Data Analyst",
        absolute_url: "https://boards.example/beta/2002",
        location: { name: "Remote - United Kingdom" },
        departments: [{ name: "Data" }],
        content: "<p>Analyse product metrics. Salary £40,000 - £50,000 per year.</p>",
        first_published: "2026-12-05T09:00:00Z",
      }),
    ),
    await addRaw(
      beta.id,
      "2003",
      ghPayload({
        id: 2003,
        title: "Account Executive",
        absolute_url: "https://boards.example/beta/2003",
        location: { name: "San Francisco, CA, United States" },
      }),
    ),
  ];
  const result = await processRawBatch(null, ids, silent);
  return { acmeGh, acmeLever, beta, ids, result };
}

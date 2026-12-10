import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { processRawBatch, reprocessStored } from "../pipeline";
import {
  addRaw,
  createSource,
  db,
  disconnect,
  ghPayload,
  leverPayload,
  resetDb,
  silent,
} from "./helpers";

const reedPayload = (over: Record<string, unknown> = {}) => ({
  jobId: 9001,
  employerName: "Acme Recruit",
  jobTitle: "Trainee DevOps Engineer",
  locationName: "Didcot",
  minimumSalary: 30000,
  maximumSalary: 40000,
  currency: "GBP",
  date: "01/12/2026",
  jobDescription: "<p>Join our trainee programme and learn DevOps on the job.</p>",
  jobUrl: "https://reed.example/jobs/9001",
  ...over,
});

const jsonLdPayload = (location: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  pageUrl: "https://acme.example/careers/1",
  posting: {
    "@type": "JobPosting",
    title: "Platform Engineer",
    url: "https://acme.example/careers/1",
    description: "<p>Build the platform.</p>",
    identifier: "jl-1",
    jobLocation: { address: location },
    ...over,
  },
});

async function jobCount() {
  return db().job.count();
}

describe("central UK policy in processRawBatch", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  it("keeps UK greenhouse jobs and drops non-UK and unknown ones", async () => {
    const src = await createSource("greenhouse-acme", "greenhouse", { boardToken: "acme" });
    const ids = [
      await addRaw(src.id, "1", ghPayload({ id: 1, location: { name: "London, UK" } })),
      await addRaw(src.id, "2", ghPayload({ id: 2, location: { name: "Zurich" } })),
      await addRaw(src.id, "3", ghPayload({ id: 3, location: { name: "Remote" } })),
      await addRaw(src.id, "4", ghPayload({ id: 4, location: { name: "Edinburgh" } })),
    ];
    const res = await processRawBatch(null, ids, silent);
    expect(res.processed).toBe(2);
    expect(res.skipped).toBe(2);
    expect(res.rejected.map((r) => [r.sourceJobId, r.reason])).toEqual([
      ["2", "not_uk"],
      ["3", "not_uk"],
    ]);
    expect((await db().job.findMany({ orderBy: { id: "asc" } })).map((j) => j.sourceJobId)).toEqual(
      ["1", "4"],
    );
  });

  it("uses a lever country of GB but rejects other countries", async () => {
    const src = await createSource("lever-acme", "lever", { site: "acme" });
    const ids = [
      await addRaw(
        src.id,
        "a",
        leverPayload({ id: "a", country: "GB", categories: { location: "Somewhere" } }),
      ),
      await addRaw(
        src.id,
        "b",
        leverPayload({ id: "b", country: "SE", categories: { location: "Stockholm" } }),
      ),
      await addRaw(
        src.id,
        "c",
        leverPayload({ id: "c", country: undefined, categories: { location: "Worldwide" } }),
      ),
    ];
    await processRawBatch(null, ids, silent);
    expect((await db().job.findMany()).map((j) => j.sourceJobId)).toEqual(["a"]);
  });

  it("applies the policy to JSON-LD pages", async () => {
    const src = await createSource("jsonld-acme", "jsonld", {
      startUrls: ["https://acme.example/careers"],
    });
    const ids = [
      await addRaw(
        src.id,
        "uk",
        jsonLdPayload({ addressLocality: "Cardiff", addressCountry: "GB" }, { identifier: "uk" }),
      ),
      await addRaw(
        src.id,
        "de",
        jsonLdPayload({ addressLocality: "Berlin", addressCountry: "DE" }, { identifier: "de" }),
      ),
      await addRaw(src.id, "none", jsonLdPayload({}, { identifier: "none" })),
    ];
    await processRawBatch(null, ids, silent);
    expect((await db().job.findMany()).map((j) => j.sourceJobId)).toEqual(["uk"]);
  });

  it("keeps unknown Reed locations by design but drops clear non-UK ones", async () => {
    const src = await createSource("reed-software", "reed", {});
    const ids = [
      await addRaw(src.id, "1", reedPayload({ jobId: 1, locationName: "Telford" })),
      await addRaw(src.id, "2", reedPayload({ jobId: 2, locationName: "Smalltown" })),
      await addRaw(src.id, "3", reedPayload({ jobId: 3, locationName: undefined })),
      await addRaw(src.id, "4", reedPayload({ jobId: 4, locationName: "Neuchatel" })),
      await addRaw(src.id, "5", reedPayload({ jobId: 5, locationName: "GU98AD" })),
      await addRaw(src.id, "6", reedPayload({ jobId: 6, locationName: "Zurich, Switzerland" })),
    ];
    const res = await processRawBatch(null, ids, silent);
    expect(res.processed).toBe(4);
    expect((await db().job.findMany({ orderBy: { id: "asc" } })).map((j) => j.sourceJobId)).toEqual(
      ["1", "2", "3", "5"],
    );
    expect(res.rejected.map((r) => r.sourceJobId)).toEqual(["4", "6"]);
  });

  it("still parses stored source configs that contain the removed ukOnly option", async () => {
    const src = await createSource("greenhouse-old", "greenhouse", {
      boardToken: "old",
      ukOnly: false,
    });
    const id = await addRaw(src.id, "9", ghPayload({ id: 9, location: { name: "Paris" } }));
    const res = await processRawBatch(null, [id], silent);
    expect(res.skipped).toBe(1);
    expect(await jobCount()).toBe(0);
  });
});

describe("reprocess with the UK policy", () => {
  beforeEach(resetDb);
  afterAll(disconnect);

  async function seedStoredNonUkJob() {
    const src = await createSource("reed-software", "reed", {});
    const ukRaw = await addRaw(src.id, "1", reedPayload({ jobId: 1, locationName: "Telford" }));
    const nonUkOld = await addRaw(
      src.id,
      "2",
      reedPayload({ jobId: 2, jobTitle: "Swiss Engineer", locationName: "Didcot" }),
      "hash-2-old",
      new Date("2026-12-01T00:00:00Z"),
    );
    await processRawBatch(null, [ukRaw, nonUkOld], silent);
    await addRaw(
      src.id,
      "2",
      reedPayload({ jobId: 2, jobTitle: "Swiss Engineer", locationName: "Neuchatel" }),
      "hash-2-new",
      new Date("2026-12-05T00:00:00Z"),
    );
    return src;
  }

  it("dry run reports what would be removed and changes nothing", async () => {
    await seedStoredNonUkJob();
    expect(await jobCount()).toBe(2);
    const clustersBefore = await db().jobCluster.count();

    const res = await reprocessStored(undefined, silent, { dryRun: true });
    expect(res.dryRun).toBe(true);
    expect(res.removed).toEqual([
      {
        sourceKey: "reed-software",
        wouldRemove: 1,
        examples: [{ title: "Swiss Engineer", location: "Neuchatel", reason: "not_uk" }],
      },
    ]);
    expect(await jobCount()).toBe(2);
    expect(await db().jobCluster.count()).toBe(clustersBefore);
  });

  it("removes stored jobs the policy now rejects and cleans up empty clusters", async () => {
    await seedStoredNonUkJob();
    const clustersBefore = await db().jobCluster.count();
    expect(clustersBefore).toBe(2);

    const res = await reprocessStored(undefined, silent);
    expect(res.dryRun).toBe(false);
    expect(res.emptyClustersRemoved).toBe(1);
    expect(res.removed[0]).toMatchObject({ sourceKey: "reed-software", wouldRemove: 1 });
    const again = await reprocessStored(undefined, silent);
    expect(again.removed).toEqual([]);
    const left = await db().job.findMany();
    expect(left.map((j) => j.sourceJobId)).toEqual(["1"]);
    expect(await db().jobCluster.count()).toBe(1);
  });

  it("dry run does not list postings that were never stored as jobs", async () => {
    const src = await createSource("reed-software", "reed", {});
    await addRaw(src.id, "7", reedPayload({ jobId: 7, locationName: "Zurich" }));
    const res = await reprocessStored(undefined, silent, { dryRun: true });
    expect(res.removed).toEqual([]);
  });
});

import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { BadRequestError, ConflictError, NotFoundError } from "../errors";
import { MAX_SAVED_JOBS_PER_USER, todayDateOnly } from "../job-input";
import {
  createManualSavedJob,
  listBoardSavedJobs,
  listSavedJobs,
  saveJob,
  savedJobManualSchema,
  savedJobPatchSchema,
  updateSavedJob,
} from "../services/saved-jobs";
import { createCluster, createUser, db, disconnect, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(disconnect);

async function twoUsers() {
  return { a: await createUser("a@example.com"), b: await createUser("b@example.com") };
}

const manual = (over: Record<string, unknown> = {}) =>
  savedJobManualSchema.parse({ title: "Backend Engineer", company: "Acme", ...over });

describe("createManualSavedJob", () => {
  it("creates a manual job with defaults", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual());
    expect(job).toMatchObject({
      clusterId: null,
      title: "Backend Engineer",
      company: "Acme",
      location: null,
      url: null,
      salaryText: null,
      appliedAt: null,
      notes: null,
      status: "saved",
      origin: "manual",
    });
  });

  it("stores every optional field and marks imported jobs", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(
      a.id,
      manual({
        location: "Leeds",
        url: "https://careers.example.com/jobs/1",
        salaryText: "£60,000 a year",
        notes: "Referred by Sam",
        status: "interview",
        appliedAt: "2026-12-01",
        origin: "imported",
      }),
    );
    expect(job).toMatchObject({
      location: "Leeds",
      url: "https://careers.example.com/jobs/1",
      salaryText: "£60,000 a year",
      notes: "Referred by Sam",
      status: "interview",
      appliedAt: "2026-12-01",
      origin: "imported",
    });
    const row = await db().savedJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(row.appliedAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("allows many manual jobs for one user (no cluster means no unique clash)", async () => {
    const { a } = await twoUsers();
    await createManualSavedJob(a.id, manual());
    await createManualSavedJob(a.id, manual());
    expect(await db().savedJob.count({ where: { userId: a.id } })).toBe(2);
  });

  it("sets the date applied to today when created straight into Applied", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual({ status: "applied" }));
    expect(job.appliedAt).toBe(todayDateOnly());
    const explicit = await createManualSavedJob(
      a.id,
      manual({ status: "applied", appliedAt: "2026-11-30" }),
    );
    expect(explicit.appliedAt).toBe("2026-11-30");
  });

  it("shows manual jobs on the board and in the list", async () => {
    const { a } = await twoUsers();
    await createManualSavedJob(a.id, manual());
    expect((await listBoardSavedJobs(a.id)).data).toHaveLength(1);
    expect((await listSavedJobs(a.id)).data[0]).toMatchObject({ origin: "manual" });
  });

  it("keeps existing crawled saves as crawled", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    expect(job).toMatchObject({ origin: "crawled", url: null, salaryText: null, appliedAt: null });
  });

  it("sets appliedAt when a crawled job is saved straight into Applied", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id, status: "applied" });
    expect(job.appliedAt).toBe(todayDateOnly());
  });
});

describe("input validation", () => {
  it("requires a title and company and caps their length", () => {
    expect(savedJobManualSchema.safeParse({ company: "Acme" }).success).toBe(false);
    expect(savedJobManualSchema.safeParse({ title: "Dev" }).success).toBe(false);
    expect(savedJobManualSchema.safeParse({ title: "  ", company: "Acme" }).success).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "x".repeat(201), company: "Acme" }).success,
    ).toBe(false);
    expect(savedJobManualSchema.safeParse({ title: "Dev", company: "x".repeat(201) }).success).toBe(
      false,
    );
    expect(
      savedJobManualSchema.safeParse({ title: "x".repeat(200), company: "Acme" }).success,
    ).toBe(true);
  });

  it("trims text and turns blank optional fields into null", () => {
    const out = manual({ title: "  Dev  ", location: "   ", salaryText: "", notes: " ", url: "" });
    expect(out).toMatchObject({
      title: "Dev",
      location: null,
      salaryText: null,
      notes: null,
      url: null,
    });
  });

  it("only accepts http and https URLs", () => {
    for (const url of [
      "javascript:alert(1)",
      "ftp://x.com/",
      "example.com",
      "data:text/html,x",
      "https://u:p@x.com/",
    ])
      expect(savedJobManualSchema.safeParse({ title: "Dev", company: "A", url }).success).toBe(
        false,
      );
    expect(manual({ url: "https://example.com/a" }).url).toBe("https://example.com/a");
  });

  it("never accepts crawled as an origin, nor unknown keys", () => {
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", origin: "crawled" }).success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", origin: "other" }).success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", clusterId: 1 }).success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", userId: "x" }).success,
    ).toBe(false);
  });

  it("validates the date applied and length limits on salary, location and notes", () => {
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", appliedAt: "2026-02-30" })
        .success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", appliedAt: "yesterday" })
        .success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", salaryText: "x".repeat(201) })
        .success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", location: "x".repeat(201) })
        .success,
    ).toBe(false);
    expect(
      savedJobManualSchema.safeParse({ title: "Dev", company: "A", notes: "x".repeat(2001) })
        .success,
    ).toBe(false);
  });

  it("requires at least one field in a patch and validates each", () => {
    expect(savedJobPatchSchema.safeParse({}).success).toBe(false);
    expect(savedJobPatchSchema.safeParse({ title: "" }).success).toBe(false);
    expect(savedJobPatchSchema.safeParse({ url: "javascript:1" }).success).toBe(false);
    expect(savedJobPatchSchema.safeParse({ appliedAt: "2026-12-01" }).success).toBe(true);
    expect(savedJobPatchSchema.safeParse({ appliedAt: null }).success).toBe(true);
    expect(savedJobPatchSchema.safeParse({ origin: "manual" }).success).toBe(false);
  });
});

describe("per-user cap", () => {
  it("refuses a new job past the cap with a clear error, and other users are unaffected", async () => {
    const { a, b } = await twoUsers();
    await db().savedJob.createMany({
      data: Array.from({ length: MAX_SAVED_JOBS_PER_USER }, (_, i) => ({
        userId: a.id,
        titleSnapshot: `Job ${i}`,
        companySnapshot: "Acme",
        origin: "manual" as const,
      })),
    });
    const err = await createManualSavedJob(a.id, manual()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).toMatchObject({ code: "saved_jobs_limit" });
    expect((err as Error).message).toContain("1000");
    expect(await db().savedJob.count({ where: { userId: a.id } })).toBe(MAX_SAVED_JOBS_PER_USER);

    const c = await createCluster("Dev", "Acme");
    await expect(saveJob(a.id, { clusterId: c.id })).rejects.toBeInstanceOf(ConflictError);

    await expect(createManualSavedJob(b.id, manual())).resolves.toMatchObject({
      title: "Backend Engineer",
    });
  });

  it("still allows saving again after removing one", async () => {
    const { a } = await twoUsers();
    await db().savedJob.createMany({
      data: Array.from({ length: MAX_SAVED_JOBS_PER_USER - 1 }, (_, i) => ({
        userId: a.id,
        titleSnapshot: `Job ${i}`,
        companySnapshot: "Acme",
        origin: "manual" as const,
      })),
    });
    await createManualSavedJob(a.id, manual());
    await expect(createManualSavedJob(a.id, manual())).rejects.toBeInstanceOf(ConflictError);
  });

  it("does not exceed the cap under parallel creates", async () => {
    const { a } = await twoUsers();
    await db().savedJob.createMany({
      data: Array.from({ length: MAX_SAVED_JOBS_PER_USER - 2 }, (_, i) => ({
        userId: a.id,
        titleSnapshot: `Job ${i}`,
        companySnapshot: "Acme",
        origin: "manual" as const,
      })),
    });
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => createManualSavedJob(a.id, manual())),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await db().savedJob.count({ where: { userId: a.id } })).toBe(MAX_SAVED_JOBS_PER_USER);
  });
});

describe("editing by origin", () => {
  it("lets manual and imported jobs edit every detail", async () => {
    const { a } = await twoUsers();
    for (const origin of ["manual", "imported"] as const) {
      const job = await createManualSavedJob(a.id, manual({ origin }));
      const updated = await updateSavedJob(a.id, job.id, {
        title: "Staff Engineer",
        company: "Beta",
        location: "Remote (UK)",
        url: "https://example.com/new",
        salaryText: "£90k",
        appliedAt: "2026-12-02",
      });
      expect(updated).toMatchObject({
        title: "Staff Engineer",
        company: "Beta",
        location: "Remote (UK)",
        url: "https://example.com/new",
        salaryText: "£90k",
        appliedAt: "2026-12-02",
        origin,
      });
      const cleared = await updateSavedJob(a.id, job.id, {
        location: null,
        url: null,
        salaryText: null,
        appliedAt: null,
      });
      expect(cleared).toMatchObject({
        location: null,
        url: null,
        salaryText: null,
        appliedAt: null,
        title: "Staff Engineer",
      });
    }
  });

  it("keeps the snapshot of a crawled job read-only but lets it set the date applied", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Backend Engineer", "Acme", "Leeds");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    for (const patch of [
      { title: "Hacked" },
      { company: "Hacked" },
      { location: "Mars" },
      { url: "https://example.com/" },
      { salaryText: "£1m" },
      { title: "Hacked", appliedAt: "2026-12-01" },
    ]) {
      const err = await updateSavedJob(a.id, job.id, patch).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestError);
      expect(err).toMatchObject({ code: "read_only_fields" });
    }
    const row = await db().savedJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(row).toMatchObject({
      titleSnapshot: "Backend Engineer",
      companySnapshot: "Acme",
      locationSnapshot: "Leeds",
      url: null,
      appliedAt: null,
    });
    const ok = await updateSavedJob(a.id, job.id, { appliedAt: "2026-12-01", notes: "sent" });
    expect(ok).toMatchObject({ appliedAt: "2026-12-01", notes: "sent", title: "Backend Engineer" });
  });

  it("also protects a crawled job whose cluster has been deleted", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    await db().job.deleteMany({ where: { clusterId: c.id } });
    await db().jobCluster.delete({ where: { id: c.id } });
    await expect(updateSavedJob(a.id, job.id, { title: "New" })).rejects.toBeInstanceOf(
      BadRequestError,
    );
  });
});

describe("date applied on status change", () => {
  it("sets today when the status becomes applied and no date is set", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual());
    const moved = await updateSavedJob(a.id, job.id, { status: "applied" });
    expect(moved.appliedAt).toBe(todayDateOnly());
  });

  it("works for crawled jobs too", async () => {
    const { a } = await twoUsers();
    const c = await createCluster("Dev", "Acme");
    const { job } = await saveJob(a.id, { clusterId: c.id });
    expect((await updateSavedJob(a.id, job.id, { status: "applied" })).appliedAt).toBe(
      todayDateOnly(),
    );
  });

  it("keeps an existing date, and an explicit date sent with the move", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual({ appliedAt: "2026-11-01" }));
    expect((await updateSavedJob(a.id, job.id, { status: "applied" })).appliedAt).toBe(
      "2026-11-01",
    );
    const other = await createManualSavedJob(a.id, manual());
    expect(
      (await updateSavedJob(a.id, other.id, { status: "applied", appliedAt: "2026-10-15" }))
        .appliedAt,
    ).toBe("2026-10-15");
  });

  it("does not set a date for other statuses and keeps it when moving on", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual());
    expect((await updateSavedJob(a.id, job.id, { status: "interview" })).appliedAt).toBeNull();
    await updateSavedJob(a.id, job.id, { status: "applied" });
    const later = await updateSavedJob(a.id, job.id, { status: "offer" });
    expect(later.appliedAt).toBe(todayDateOnly());
  });

  it("does not refill a date the user cleared while the status stays put", async () => {
    const { a } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual({ status: "applied" }));
    const cleared = await updateSavedJob(a.id, job.id, { appliedAt: null });
    expect(cleared.appliedAt).toBeNull();
  });
});

describe("isolation between users", () => {
  it("is 404 when another user edits a manual job, and nothing changes", async () => {
    const { a, b } = await twoUsers();
    const job = await createManualSavedJob(a.id, manual());
    await expect(updateSavedJob(b.id, job.id, { title: "Taken over" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateSavedJob(b.id, job.id, { appliedAt: "2026-12-01" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const row = await db().savedJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(row).toMatchObject({ titleSnapshot: "Backend Engineer", appliedAt: null });
  });

  it("never lists one user's manual jobs for another", async () => {
    const { a, b } = await twoUsers();
    await createManualSavedJob(a.id, manual({ title: "Secret job" }));
    expect((await listSavedJobs(b.id)).data).toEqual([]);
    expect((await listBoardSavedJobs(b.id)).data).toEqual([]);
  });

  it("shows manual jobs to their owner whatever source visibility says", async () => {
    const { a } = await twoUsers();
    await createManualSavedJob(a.id, manual());
    const { PUBLIC_SCOPE } = await import("../services/visibility");
    expect((await listBoardSavedJobs(a.id, PUBLIC_SCOPE)).data).toHaveLength(1);
  });
});

describe("migration", () => {
  it("defaults existing-style inserts to crawled with empty new columns", async () => {
    const { a } = await twoUsers();
    const row = await db().savedJob.create({
      data: { userId: a.id, titleSnapshot: "Old", companySnapshot: "Co" },
    });
    expect(row).toMatchObject({ origin: "crawled", url: null, salaryText: null, appliedAt: null });
  });
});

import { describe, expect, it } from "@jest/globals";
import type { z } from "zod";
import type { JobDetail, JobSearchResult, RunSummary, Stats } from "@ujc/core/services";
import {
  jobDetailSchema,
  jobSearchResultSchema,
  jobsQuerySchema,
  runSchema,
  runsQuerySchema,
  statsSchema,
} from "@/lib/api/schemas";

type Assert<_T extends true> = void;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export type SchemaMatchesServices = [
  Assert<Same<z.infer<typeof jobSearchResultSchema>, JobSearchResult>>,
  Assert<Same<z.infer<typeof jobDetailSchema>, JobDetail>>,
  Assert<Same<z.infer<typeof statsSchema>, Stats>>,
  Assert<Same<z.infer<typeof runSchema>, RunSummary>>,
];

describe("jobSearchResultSchema", () => {
  it("summarises sources instead of listing every listing", () => {
    const shape = Object.keys(jobSearchResultSchema.shape);
    expect(shape).toContain("listingCount");
    expect(shape).toContain("sources");
    expect(shape).not.toContain("listings");
  });
});

describe("jobsQuerySchema", () => {
  it("applies defaults", () => {
    expect(jobsQuerySchema.parse({})).toEqual({ sort: "newest", page: 1, pageSize: 20 });
  });

  it("coerces numeric strings and caps pageSize at 100", () => {
    const parsed = jobsQuerySchema.parse({ salaryMin: "50000", pageSize: "500", page: "2" });
    expect(parsed).toMatchObject({ salaryMin: 50000, pageSize: 100, page: 2 });
    expect(jobsQuerySchema.parse({ pageSize: "100" }).pageSize).toBe(100);
    expect(jobsQuerySchema.parse({ pageSize: "101" }).pageSize).toBe(100);
  });

  it("accepts a role category and leaves it unset by default", () => {
    expect(jobsQuerySchema.parse({ category: "software_engineering" }).category).toBe(
      "software_engineering",
    );
    expect(jobsQuerySchema.parse({ category: "other" }).category).toBe("other");
    expect(jobsQuerySchema.parse({}).category).toBeUndefined();
  });

  it.each([
    { remote: "unknown" },
    { remote: "moon" },
    { employmentType: "unknown" },
    { source: "bing" },
    { category: "sales" },
    { sort: "random" },
    { page: "0" },
    { pageSize: "0" },
    { salaryMin: "-5" },
    { postedWithinDays: "400" },
    { q: "x".repeat(201) },
  ])("rejects %j", (query) => {
    expect(jobsQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("runsQuerySchema", () => {
  it("accepts a status filter and rejects unknown statuses", () => {
    expect(runsQuerySchema.parse({ status: "failed" }).status).toBe("failed");
    expect(runsQuerySchema.safeParse({ status: "done" }).success).toBe(false);
  });
});

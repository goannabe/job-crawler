import { describe, expect, it } from "@jest/globals";
import { CATEGORY_FILTER_OPTIONS, parseJobSearchParams } from "./job-search-params";

describe("parseJobSearchParams", () => {
  it("reads every filter from the query string", () => {
    expect(
      parseJobSearchParams({
        q: " react ",
        location: "Leeds",
        remote: "hybrid",
        type: "contract",
        source: "lever",
        category: "software_engineering",
        minSalary: "50000",
        posted: "7",
        sort: "salary",
        page: "3",
        pageSize: "50",
      }),
    ).toEqual({
      q: "react",
      location: "Leeds",
      remote: "hybrid",
      employmentType: "contract",
      source: "lever",
      category: "software_engineering",
      salaryMin: 50000,
      postedWithinDays: 7,
      sort: "salary",
      page: 3,
      pageSize: 50,
    });
  });

  it("drops values it does not recognise", () => {
    const parsed = parseJobSearchParams({
      remote: "moon",
      type: "weekly",
      source: "bing",
      category: "sales",
      minSalary: "lots",
      sort: "random",
    });
    expect(parsed).toMatchObject({ sort: "newest", page: 1 });
    expect(parsed.remote).toBeUndefined();
    expect(parsed.employmentType).toBeUndefined();
    expect(parsed.source).toBeUndefined();
    expect(parsed.category).toBeUndefined();
    expect(parsed.salaryMin).toBeUndefined();
  });

  it("keeps the fixed category whatever the URL says", () => {
    expect(parseJobSearchParams({ category: "other" }, "software_engineering").category).toBe(
      "software_engineering",
    );
    expect(parseJobSearchParams({}, "software_engineering").category).toBe("software_engineering");
  });

  it("takes the first value of a repeated parameter", () => {
    expect(parseJobSearchParams({ q: ["a", "b"] }).q).toBe("a");
  });
});

describe("CATEGORY_FILTER_OPTIONS", () => {
  it("offers all roles, software engineering and other roles", () => {
    expect(CATEGORY_FILTER_OPTIONS.map((o) => o.value)).toEqual([
      "",
      "software_engineering",
      "other",
    ]);
    expect(CATEGORY_FILTER_OPTIONS.map((o) => o.label)).toContain("Other roles");
  });

  it("round-trips every option through the query string", () => {
    for (const o of CATEGORY_FILTER_OPTIONS)
      expect(parseJobSearchParams({ category: o.value }).category).toBe(o.value || undefined);
  });
});

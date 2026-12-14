import { describe, expect, it } from "@jest/globals";
import {
  dateOnlyToDate,
  dateToDateOnly,
  isDateOnly,
  normalizeHttpUrl,
  SAVED_JOB_LIMITS,
  todayDateOnly,
} from "./job-input";

describe("normalizeHttpUrl", () => {
  it("accepts and canonicalises http and https URLs", () => {
    expect(normalizeHttpUrl(" https://example.com/jobs/1?x=1#top ")).toBe(
      "https://example.com/jobs/1?x=1#top",
    );
    expect(normalizeHttpUrl("http://example.com")).toBe("http://example.com/");
  });

  it.each([
    "",
    "   ",
    "example.com/jobs",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,hi",
    "file:///etc/passwd",
    "ftp://example.com/",
    "mailto:a@b.co",
    "https://user:pw@example.com/",
    "//example.com",
  ])("rejects %j", (value) => {
    expect(normalizeHttpUrl(value)).toBeNull();
  });

  it("rejects over-long URLs", () => {
    expect(normalizeHttpUrl(`https://example.com/${"a".repeat(SAVED_JOB_LIMITS.url)}`)).toBeNull();
  });
});

describe("date-only helpers", () => {
  it("validates calendar dates", () => {
    expect(isDateOnly("2026-12-14")).toBe(true);
    expect(isDateOnly("2024-02-29")).toBe(true);
    expect(isDateOnly("2026-02-29")).toBe(false);
    expect(isDateOnly("2026-13-01")).toBe(false);
    expect(isDateOnly("2026-12-32")).toBe(false);
    expect(isDateOnly("1999-12-31")).toBe(false);
    expect(isDateOnly("2101-01-01")).toBe(false);
    expect(isDateOnly("14/12/2026")).toBe(false);
    expect(isDateOnly("2026-12-14T00:00:00Z")).toBe(false);
    expect(isDateOnly("")).toBe(false);
  });

  it("round-trips between strings and UTC dates", () => {
    const d = dateOnlyToDate("2026-12-14");
    expect(d.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(dateToDateOnly(d)).toBe("2026-12-14");
  });

  it("uses the London calendar day for today, in winter", () => {
    expect(todayDateOnly(new Date("2026-12-14T23:59:59Z"))).toBe("2026-12-14");
    expect(todayDateOnly(new Date("2026-12-15T00:00:00Z"))).toBe("2026-12-15");
  });

  it("rolls over at London midnight during summer time", () => {
    expect(todayDateOnly(new Date("2026-07-14T22:59:59Z"))).toBe("2026-07-14");
    expect(todayDateOnly(new Date("2026-07-14T23:00:00Z"))).toBe("2026-07-15");
    expect(todayDateOnly(new Date("2026-03-28T23:59:59Z"))).toBe("2026-03-28");
    expect(todayDateOnly(new Date("2026-03-29T22:59:59Z"))).toBe("2026-03-29");
    expect(todayDateOnly(new Date("2026-03-29T23:00:00Z"))).toBe("2026-03-30");
  });
});

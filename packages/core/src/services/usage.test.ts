import { describe, expect, it } from "@jest/globals";
import { londonDayStart, londonNextDayStart, remainingAllowance } from "./usage";

const iso = (d: Date) => d.toISOString();

describe("londonDayStart", () => {
  it("is 00:00 UTC on a GMT date", () => {
    expect(iso(londonDayStart(new Date("2026-12-10T10:00:00Z")))).toBe("2026-12-10T00:00:00.000Z");
    expect(iso(londonNextDayStart(new Date("2026-12-10T10:00:00Z")))).toBe(
      "2026-12-11T00:00:00.000Z",
    );
  });

  it("is 23:00 UTC the evening before on a BST date", () => {
    expect(iso(londonDayStart(new Date("2026-07-15T12:00:00Z")))).toBe("2026-07-14T23:00:00.000Z");
    expect(iso(londonNextDayStart(new Date("2026-07-15T12:00:00Z")))).toBe(
      "2026-07-15T23:00:00.000Z",
    );
  });

  it("switches day at London midnight, not UTC midnight, in summer", () => {
    expect(iso(londonDayStart(new Date("2026-07-15T22:59:59Z")))).toBe("2026-07-14T23:00:00.000Z");
    expect(iso(londonDayStart(new Date("2026-07-15T23:00:00Z")))).toBe("2026-07-15T23:00:00.000Z");
    expect(iso(londonDayStart(new Date("2026-07-15T23:30:00Z")))).toBe("2026-07-15T23:00:00.000Z");
  });

  it("switches day at UTC midnight in winter", () => {
    expect(iso(londonDayStart(new Date("2026-12-10T23:59:59Z")))).toBe("2026-12-10T00:00:00.000Z");
    expect(iso(londonDayStart(new Date("2026-12-11T00:00:00Z")))).toBe("2026-12-11T00:00:00.000Z");
  });

  it("handles the 23-hour and 25-hour days around clock changes", () => {
    const spring = new Date("2026-03-29T12:00:00Z");
    expect(iso(londonDayStart(spring))).toBe("2026-03-29T00:00:00.000Z");
    expect(iso(londonNextDayStart(spring))).toBe("2026-03-29T23:00:00.000Z");
    const autumn = new Date("2026-10-25T12:00:00Z");
    expect(iso(londonDayStart(autumn))).toBe("2026-10-24T23:00:00.000Z");
    expect(iso(londonNextDayStart(autumn))).toBe("2026-10-26T00:00:00.000Z");
  });
});

describe("remainingAllowance", () => {
  it("never goes below zero", () => {
    expect(remainingAllowance(200, 120)).toBe(80);
    expect(remainingAllowance(200, 200)).toBe(0);
    expect(remainingAllowance(200, 350)).toBe(0);
  });
});

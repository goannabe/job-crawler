import { describe, expect, it } from "@jest/globals";
import { formatSalaryText } from "./salary-text";

describe("formatSalaryText", () => {
  it("formats a range with a period", () => {
    expect(formatSalaryText({ min: 60000, max: 75000, currency: "GBP", period: "year" })).toBe(
      "£60,000 - £75,000 a year",
    );
  });

  it("formats a single value and other currencies", () => {
    expect(formatSalaryText({ min: 450, currency: "GBP", period: "day" })).toBe("£450 a day");
    expect(formatSalaryText({ max: 90000, currency: "USD", period: "year" })).toBe(
      "$90,000 a year",
    );
    expect(formatSalaryText({ min: 50, max: 50, currency: "EUR", period: "hour" })).toBe(
      "€50 an hour",
    );
    expect(formatSalaryText({ min: 1000, currency: "chf" })).toBe("CHF 1,000");
  });

  it("keeps pence and drops the period when unknown", () => {
    expect(formatSalaryText({ min: 12.5, currency: "GBP", period: "hour" })).toBe("£12.50 an hour");
    expect(formatSalaryText({ min: 30000, currency: "GBP", period: null })).toBe("£30,000");
  });

  it("returns null without a usable amount", () => {
    expect(formatSalaryText(null)).toBeNull();
    expect(formatSalaryText(undefined)).toBeNull();
    expect(formatSalaryText({})).toBeNull();
    expect(formatSalaryText({ min: 0, max: 0, currency: "GBP" })).toBeNull();
    expect(formatSalaryText({ min: Number.NaN })).toBeNull();
  });
});

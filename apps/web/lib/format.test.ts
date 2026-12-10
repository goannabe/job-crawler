import { describe, expect, it } from "@jest/globals";
import { formatDate, formatMoney } from "./format";

describe("formatMoney", () => {
  it("formats pence as pounds", () => {
    expect(formatMoney(300, "gbp")).toBe("£3.00");
    expect(formatMoney(1250, "GBP")).toBe("£12.50");
    expect(formatMoney(0, "gbp")).toBe("£0.00");
  });

  it("falls back for an invalid currency code", () => {
    expect(formatMoney(300, "??")).toBe("3.00 ??");
  });
});

describe("formatDate", () => {
  it("formats in en-GB", () => {
    expect(formatDate(new Date("2027-01-10T12:00:00Z"))).toBe("10 Jan 2027");
    expect(formatDate("2027-01-10T12:00:00Z")).toBe("10 Jan 2027");
  });
});

import { describe, expect, it } from "@jest/globals";
import { normalizeCron, validateCron } from "./cron";

describe("validateCron", () => {
  it.each([
    "0 6 * * 1,4",
    "30 7 * * *",
    "0 */6 * * *",
    "30 9 * * mon-fri",
    "0 0 1 jan *",
    "15 3 * * 7",
    "  0   6  *  *  1  ",
  ])("accepts %j", (expr) => {
    expect(validateCron(expr)).toBeNull();
  });

  it.each([
    ["", "5 fields"],
    ["0 6 * *", "5 fields"],
    ["0 0 6 * * *", "5 fields"],
    ["60 6 * * *", "minute"],
    ["0 24 * * *", "hour"],
    ["0 6 32 * *", "day of month"],
    ["0 6 * 13 *", "month"],
    ["0 6 * * 8", "day of week"],
    ["0 6 * * xyz", "day of week"],
    ["0 6-3 * * *", "range"],
    ["0 */0 * * *", "step"],
    ["0 6 * * 1//2", "day of week"],
    ["a b c d e", "minute"],
  ])("rejects %j", (expr, fragment) => {
    expect(validateCron(expr)).toContain(fragment);
  });

  it.each([
    ["0 6 31 4 *", "never fires"],
    ["0 6 30 2 *", "never fires"],
    ["0 6 31 6 *", "never fires"],
  ])("rejects impossible date %j that BullMQ would refuse", (expr, fragment) => {
    expect(validateCron(expr)).toContain(fragment);
  });

  it("accepts a real leap-day schedule", () => {
    expect(validateCron("0 6 29 2 *")).toBeNull();
  });

  it.each([
    "* * * * *",
    "*/5 * * * *",
    "0-30 * * * *",
    "*/15 6 * * *",
    "0,30 * * * *",
    "0,5,10,15 * * * *",
  ])("rejects %j because it would crawl more than hourly", (expr) => {
    expect(validateCron(expr)).toContain("hourly");
  });
});

describe("normalizeCron", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeCron("  0   6 * *\t1,4 ")).toBe("0 6 * * 1,4");
  });
});

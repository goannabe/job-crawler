import { describe, expect, it } from "@jest/globals";
import { parseEnv } from "./env";

describe("ENABLE_SCHEDULER", () => {
  it("is off when unset", () => {
    expect(parseEnv({}).ENABLE_SCHEDULER).toBe(false);
  });

  it.each(["true", "TRUE", "True"])("is on for %s", (v) => {
    expect(parseEnv({ ENABLE_SCHEDULER: v }).ENABLE_SCHEDULER).toBe(true);
  });

  it.each(["false", "", "1", "yes", "on"])("is off for %j", (v) => {
    expect(parseEnv({ ENABLE_SCHEDULER: v }).ENABLE_SCHEDULER).toBe(false);
  });
});

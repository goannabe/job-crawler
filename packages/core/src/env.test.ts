import { describe, expect, it } from "@jest/globals";
import { parseEnv } from "./env";

describe("ADMIN_API_TOKEN", () => {
  it("is undefined when unset or blank", () => {
    expect(parseEnv({}).ADMIN_API_TOKEN).toBeUndefined();
    expect(parseEnv({ ADMIN_API_TOKEN: "  " }).ADMIN_API_TOKEN).toBeUndefined();
  });

  it("is trimmed when set", () => {
    expect(parseEnv({ ADMIN_API_TOKEN: " secret-token " }).ADMIN_API_TOKEN).toBe("secret-token");
  });
});

describe("removed scheduler variables", () => {
  it("are no longer part of the parsed env", () => {
    const parsed = parseEnv({ ENABLE_SCHEDULER: "true", CRAWL_INTERVAL_MINUTES: "5" });
    expect(parsed).not.toHaveProperty("ENABLE_SCHEDULER");
    expect(parsed).not.toHaveProperty("CRAWL_INTERVAL_MINUTES");
  });
});

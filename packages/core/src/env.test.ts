import { describe, expect, it } from "@jest/globals";
import { parseEnv } from "./env";

describe("auth env", () => {
  it("defaults: no secrets, local URL, no admins", () => {
    const e = parseEnv({});
    expect(e.BETTER_AUTH_SECRET).toBeUndefined();
    expect(e.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(e.GOOGLE_CLIENT_SECRET).toBeUndefined();
    expect(e.BETTER_AUTH_URL).toBe("http://localhost:3000");
    expect(e.ADMIN_EMAILS).toBe("");
  });

  it("treats blank secrets as unset and trims them", () => {
    expect(parseEnv({ GOOGLE_CLIENT_ID: "  " }).GOOGLE_CLIENT_ID).toBeUndefined();
    expect(parseEnv({ BETTER_AUTH_SECRET: " s3cret " }).BETTER_AUTH_SECRET).toBe("s3cret");
  });

  it("no longer reads ADMIN_API_TOKEN", () => {
    expect(parseEnv({ ADMIN_API_TOKEN: "x" })).not.toHaveProperty("ADMIN_API_TOKEN");
  });
});

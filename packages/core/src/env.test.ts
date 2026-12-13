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

describe("deployment env", () => {
  it("defaults to the queue runner with no GitHub settings", () => {
    const e = parseEnv({});
    expect(e.CRAWL_RUNNER).toBe("queue");
    expect(e.GITHUB_DISPATCH_TOKEN).toBeUndefined();
    expect(e.GITHUB_REPOSITORY).toBeUndefined();
    expect(e.GITHUB_CRAWL_WORKFLOW).toBe("crawl.yml");
    expect(e.GITHUB_CRAWL_REF).toBe("main");
    expect(e.DIRECT_DATABASE_URL).toBeUndefined();
  });

  it("accepts github and treats blank values as unset", () => {
    expect(parseEnv({ CRAWL_RUNNER: "github" }).CRAWL_RUNNER).toBe("github");
    expect(parseEnv({ CRAWL_RUNNER: "" }).CRAWL_RUNNER).toBe("queue");
    expect(parseEnv({ GITHUB_CRAWL_REF: " " }).GITHUB_CRAWL_REF).toBe("main");
    expect(parseEnv({ GITHUB_DISPATCH_TOKEN: " " }).GITHUB_DISPATCH_TOKEN).toBeUndefined();
    expect(parseEnv({ DIRECT_DATABASE_URL: "" }).DIRECT_DATABASE_URL).toBeUndefined();
  });

  it("defaults APIFY_PROFILE to jobs-default and trims it", () => {
    expect(parseEnv({}).APIFY_PROFILE).toBe("jobs-default");
    expect(parseEnv({ APIFY_PROFILE: " " }).APIFY_PROFILE).toBe("jobs-default");
    expect(parseEnv({ APIFY_PROFILE: " custom " }).APIFY_PROFILE).toBe("custom");
  });

  it("rejects an unknown runner", () => {
    expect(() => parseEnv({ CRAWL_RUNNER: "kubernetes" })).toThrow();
  });
});

describe("crawler identity", () => {
  it("defaults to the project repository URL", () => {
    expect(parseEnv({}).CRAWLER_USER_AGENT).toBe(
      "UKJobCrawler/0.1 (+https://github.com/goannabe/job-crawler)",
    );
  });

  it("can be overridden", () => {
    expect(parseEnv({ CRAWLER_USER_AGENT: "Other/1.0" }).CRAWLER_USER_AGENT).toBe("Other/1.0");
  });
});

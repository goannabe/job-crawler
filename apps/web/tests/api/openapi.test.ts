import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { freshLimiter, mockEnv, request } from "./helpers";

type Doc = {
  openapi: string;
  paths: Record<
    string,
    Record<
      string,
      {
        parameters?: { name: string; required: boolean; schema: Record<string, unknown> }[];
        security?: unknown[];
      }
    >
  >;
  components: {
    schemas: Record<string, Record<string, unknown>>;
    securitySchemes: Record<string, unknown>;
  };
};

let spec: typeof import("@/app/api/v1/openapi.json/route");
let docs: typeof import("@/app/api/docs/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  spec = await import("@/app/api/v1/openapi.json/route");
  docs = await import("@/app/api/docs/route");
});

beforeEach(async () => {
  await freshLimiter();
});

describe("GET /api/v1/openapi.json", () => {
  it("serves an OpenAPI document with every endpoint", async () => {
    const res = await spec.GET(request("/api/v1/openapi.json"), undefined);
    expect(res.status).toBe(200);
    const doc = (await res.json()) as Doc;
    expect(doc.openapi).toMatch(/^3\.0/);
    expect(Object.keys(doc.paths).sort()).toEqual([
      "/api/v1/billing/checkout",
      "/api/v1/billing/portal",
      "/api/v1/crawl/run",
      "/api/v1/crawl/runs",
      "/api/v1/crawl/settings",
      "/api/v1/jobs",
      "/api/v1/jobs/{clusterId}",
      "/api/v1/me",
      "/api/v1/me/billing",
      "/api/v1/me/saved-jobs",
      "/api/v1/me/saved-jobs/import-preview",
      "/api/v1/me/saved-jobs/manual",
      "/api/v1/me/saved-jobs/{id}",
      "/api/v1/sources",
      "/api/v1/sources/{key}",
      "/api/v1/stats",
      "/api/v1/webhooks/stripe",
    ]);
  });

  it("derives query parameters from the zod schemas", () => {
    const doc = buildOpenApiDocument() as unknown as Doc;
    const params = doc.paths["/api/v1/jobs"]!.get!.parameters!;
    const byName = Object.fromEntries(params.map((p) => [p.name, p]));
    expect(Object.keys(byName).sort()).toEqual(
      [
        "category",
        "employmentType",
        "location",
        "page",
        "pageSize",
        "postedWithinDays",
        "q",
        "remote",
        "salaryMin",
        "sort",
        "source",
      ].sort(),
    );
    expect(byName.remote!.schema.enum).toEqual(["onsite", "hybrid", "remote"]);
    expect(byName.source!.schema.enum).toEqual(["reed", "greenhouse", "lever", "jsonld", "apify"]);
    expect(byName.category!.schema.enum).toEqual(["software_engineering", "other"]);
    expect(byName.salaryMin!.schema.type).toBe("integer");
    expect(byName.q!.required).toBe(false);
    expect(byName.page!.required).toBe(false);
  });

  it("marks admin and account operations as cookie-protected and public ones as open", () => {
    const doc = buildOpenApiDocument() as unknown as Doc;
    expect(doc.paths["/api/v1/crawl/settings"]!.patch!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/me"]!.get!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/me/saved-jobs/{id}"]!.delete!.security).toEqual([
      { sessionCookie: [] },
    ]);
    expect(doc.paths["/api/v1/crawl/run"]!.post!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/jobs"]!.get!.security).toBeUndefined();
    expect(doc.paths["/api/v1/billing/checkout"]!.post!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/billing/portal"]!.post!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/me/billing"]!.get!.security).toEqual([{ sessionCookie: [] }]);
    expect(doc.paths["/api/v1/webhooks/stripe"]!.post!.security).toBeUndefined();
    expect(doc.components.securitySchemes.sessionCookie).toMatchObject({
      type: "apiKey",
      in: "cookie",
    });
    expect(doc.components.securitySchemes).not.toHaveProperty("adminToken");
  });

  it("describes the settings body from the shared schema, with dates as date-time", () => {
    const doc = buildOpenApiDocument() as unknown as Doc;
    const schemas = doc.components.schemas;
    expect(Object.keys(schemas).sort()).toEqual(
      [
        "BillingCheckout",
        "BillingOverview",
        "BillingUrl",
        "CrawlRunStarted",
        "CrawlSettings",
        "CrawlSettingsPatch",
        "CrawlSettingsUpdated",
        "Error",
        "ImportPreviewRequest",
        "ImportPreviewResult",
        "JobDetail",
        "JobSearchPage",
        "Me",
        "RunPage",
        "SavedJob",
        "SavedJobCreate",
        "SavedJobManualCreate",
        "SavedJobPage",
        "SavedJobPatch",
        "SourceList",
        "SourceVisibility",
        "SourceVisibilityPatch",
        "Stats",
        "StripeWebhookAck",
      ].sort(),
    );
    const props = schemas.CrawlSettings!.properties as Record<string, Record<string, unknown>>;
    expect(props.updatedAt).toMatchObject({ type: "string", format: "date-time" });
    expect(Object.keys(props.providers!.properties as object)).toEqual([
      "reed",
      "greenhouse",
      "lever",
      "jsonld",
      "apify",
    ]);
  });

  it("documents per-provider daily limits, read-only usage, skipped providers and the limit flag", () => {
    const doc = buildOpenApiDocument() as unknown as Doc;
    const schemas = doc.components.schemas;
    const text = JSON.stringify(schemas);
    expect(text).not.toContain("maxResultsPerRun");
    const settings = schemas.CrawlSettings!.properties as Record<string, Record<string, unknown>>;
    const limits = settings.limits!.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(limits.dailyMaxPerProvider!.properties as object)).toEqual([
      "reed",
      "greenhouse",
      "lever",
      "jsonld",
      "apify",
    ]);
    expect(Object.keys(settings.usage!.properties as object)).toEqual([
      "reed",
      "greenhouse",
      "lever",
      "jsonld",
      "apify",
    ]);
    const patch = schemas.CrawlSettingsPatch!.properties as Record<string, unknown>;
    expect(patch).not.toHaveProperty("usage");
    expect(patch).not.toHaveProperty("fixed");
    expect(Object.keys((schemas.CrawlRunStarted!.properties as object) ?? {})).toContain("skipped");
    expect(schemas.RunPage).toBeDefined();
    expect(text).toContain("limitReached");
    expect(text).toContain("dailyMaxPerProviderCeiling");
    expect(Object.keys(settings.apifySpend!.properties as object)).toEqual([
      "usedUsd",
      "budgetUsd",
      "month",
    ]);
    expect(settings.apifyConfigured).toMatchObject({ type: "boolean" });
    expect(patch).not.toHaveProperty("apifySpend");
    expect(patch).not.toHaveProperty("apifyConfigured");
  });

  it("returns 429 once the read limit is spent", async () => {
    let last: Response | undefined;
    for (let i = 0; i <= 60; i++) last = await spec.GET(request("/api/v1/openapi.json"), undefined);
    expect(last!.status).toBe(429);
  });
});

describe("GET /api/docs", () => {
  it("serves an HTML viewer pointing at the spec", async () => {
    const res = docs.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("/api/v1/openapi.json");
    expect(html).toContain("@scalar/api-reference@1.87.1/");
    expect(html).toMatch(/integrity="sha384-[A-Za-z0-9+/]+=*"/);
    expect(html).toContain('crossorigin="anonymous"');
  });
});

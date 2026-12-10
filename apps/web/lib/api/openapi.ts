import { z } from "zod";
import {
  crawlRunStartedSchema,
  crawlSettingsPatchSchema,
  crawlSettingsViewSchema,
  crawlSettingsUpdatedSchema,
  errorSchema,
  jobDetailSchema,
  jobSearchPageSchema,
  jobsQuerySchema,
  meSchema,
  runPageSchema,
  runsQuerySchema,
  savedJobCreateSchema,
  savedJobPageSchema,
  savedJobPatchSchema,
  savedJobSchema,
  savedJobsQuerySchema,
  statsSchema,
} from "./schemas";

type JsonSchema = Record<string, unknown>;

const toJson = (schema: z.ZodType, io: "input" | "output" = "output"): JsonSchema => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    io,
    unrepresentable: "any",
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === "date") {
        jsonSchema.type = "string";
        jsonSchema.format = "date-time";
      }
    },
  }) as JsonSchema;
  return rest;
};

function queryParameters(schema: z.ZodObject) {
  return Object.entries(schema.shape).map(([name, field]) => {
    const f = field as z.ZodType;
    const { description, ...jsonSchema } = toJson(f, "input") as JsonSchema & {
      description?: string;
    };
    return {
      name,
      in: "query",
      required: !f.safeParse(undefined).success,
      ...(description ? { description } : {}),
      schema: jsonSchema,
    };
  });
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const jsonContent = (schema: JsonSchema) => ({ "application/json": { schema } });
const errorResponse = (description: string) => ({
  description,
  content: jsonContent(ref("Error")),
});

const rateLimited = errorResponse("Rate limit exceeded. See the Retry-After header.");
const unauthorized = errorResponse("Not signed in (no valid session cookie)");
const forbidden = errorResponse("Signed in, but the admin role is required");
const crossSite = errorResponse("Cross-site request refused (Origin or Sec-Fetch-Site mismatch)");
const adminSecurity = [{ sessionCookie: [] }];
const userSecurity = [{ sessionCookie: [] }];
const savedJobId = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "integer", minimum: 1 },
};

export function buildOpenApiDocument(): JsonSchema {
  return {
    openapi: "3.0.3",
    info: {
      title: "UK Job Crawler API",
      version: "1.0.0",
      description:
        "Public job search endpoints, signed-in endpoints (/me) and admin endpoints for crawl settings. Sign in with Google at /sign-in: the session is an HttpOnly cookie, so these endpoints are called from the browser (same origin) and need no token. Admin endpoints also need the admin role (an email in ADMIN_EMAILS). State-changing requests from another origin are refused with 403. Reads are limited to 60 requests per minute per IP, admin writes to 10, saved-job writes to 60. Every response carries X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Reset (epoch seconds).",
    },
    servers: [{ url: "/" }],
    tags: [{ name: "Jobs" }, { name: "Stats" }, { name: "Account" }, { name: "Crawl (admin)" }],
    paths: {
      "/api/v1/jobs": {
        get: {
          tags: ["Jobs"],
          summary: "Search jobs, one row per de-duplicated cluster",
          parameters: queryParameters(jobsQuerySchema),
          responses: {
            "200": { description: "A page of jobs", content: jsonContent(ref("JobSearchPage")) },
            "400": errorResponse("Invalid query parameters"),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/jobs/{clusterId}": {
        get: {
          tags: ["Jobs"],
          summary: "One job with every source it was found on",
          parameters: [
            {
              name: "clusterId",
              in: "path",
              required: true,
              schema: { type: "integer", minimum: 1 },
            },
          ],
          responses: {
            "200": { description: "Job detail", content: jsonContent(ref("JobDetail")) },
            "400": errorResponse("clusterId is not a positive integer"),
            "404": errorResponse("Unknown cluster"),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/stats": {
        get: {
          tags: ["Stats"],
          summary: "Counts of jobs, clusters, merged duplicates and sources",
          responses: {
            "200": { description: "Counts", content: jsonContent(ref("Stats")) },
            "429": rateLimited,
          },
        },
      },
      "/api/v1/me": {
        get: {
          tags: ["Account"],
          summary: "The signed-in user",
          description:
            "Supporter status is not part of the response yet (it arrives with payments in M4).",
          security: userSecurity,
          responses: {
            "200": { description: "The current user", content: jsonContent(ref("Me")) },
            "401": unauthorized,
            "429": rateLimited,
          },
        },
      },
      "/api/v1/me/saved-jobs": {
        get: {
          tags: ["Account"],
          summary: "Your saved jobs, newest first",
          security: userSecurity,
          parameters: queryParameters(savedJobsQuerySchema),
          responses: {
            "200": {
              description: "A page of saved jobs",
              content: jsonContent(ref("SavedJobPage")),
            },
            "400": errorResponse("Invalid query parameters"),
            "401": unauthorized,
            "429": rateLimited,
          },
        },
        post: {
          tags: ["Account"],
          summary: "Save a job",
          description:
            "Creates the row and snapshots title, company and location. Saving a job you already saved returns the existing row with 200.",
          security: userSecurity,
          requestBody: { required: true, content: jsonContent(ref("SavedJobCreate")) },
          responses: {
            "201": { description: "Saved", content: jsonContent(ref("SavedJob")) },
            "200": { description: "Already saved", content: jsonContent(ref("SavedJob")) },
            "400": errorResponse("Invalid body"),
            "401": unauthorized,
            "403": crossSite,
            "404": errorResponse("Unknown cluster"),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/me/saved-jobs/{id}": {
        patch: {
          tags: ["Account"],
          summary: "Change a saved job's status or notes",
          security: userSecurity,
          parameters: [savedJobId],
          requestBody: { required: true, content: jsonContent(ref("SavedJobPatch")) },
          responses: {
            "200": { description: "Updated", content: jsonContent(ref("SavedJob")) },
            "400": errorResponse("Invalid id or body"),
            "401": unauthorized,
            "403": crossSite,
            "404": errorResponse(
              "No such saved job for this user (other users' ids look the same)",
            ),
            "429": rateLimited,
          },
        },
        delete: {
          tags: ["Account"],
          summary: "Remove a saved job",
          security: userSecurity,
          parameters: [savedJobId],
          responses: {
            "204": { description: "Removed" },
            "400": errorResponse("Invalid id"),
            "401": unauthorized,
            "403": crossSite,
            "404": errorResponse("No such saved job for this user"),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/crawl/settings": {
        get: {
          tags: ["Crawl (admin)"],
          summary: "Current crawl settings",
          security: adminSecurity,
          responses: {
            "200": { description: "Settings", content: jsonContent(ref("CrawlSettings")) },
            "401": unauthorized,
            "403": forbidden,
            "429": rateLimited,
          },
        },
        patch: {
          tags: ["Crawl (admin)"],
          summary: "Partially update crawl settings",
          description:
            "Only the fields you send change. Saving the schedule upserts or removes the BullMQ job scheduler immediately. The cron must have 5 fields and run at most hourly; the timezone is fixed to Europe/London.",
          security: adminSecurity,
          requestBody: { required: true, content: jsonContent(ref("CrawlSettingsPatch")) },
          responses: {
            "200": {
              description:
                "Updated settings. scheduleSync is pending when the row was saved but the scheduler sync failed",
              content: jsonContent(ref("CrawlSettingsUpdated")),
            },
            "400": errorResponse("Invalid body, for example a bad cron expression"),
            "401": unauthorized,
            "403": forbidden,
            "429": rateLimited,
          },
        },
      },
      "/api/v1/crawl/run": {
        post: {
          tags: ["Crawl (admin)"],
          summary: "Crawl now with the current settings across every enabled provider",
          security: adminSecurity,
          responses: {
            "202": {
              description:
                "Crawl queued. skipped lists providers left out because their daily limit is used up",
              content: jsonContent(ref("CrawlRunStarted")),
            },
            "400": errorResponse("No sources belong to an enabled provider"),
            "401": unauthorized,
            "403": forbidden,
            "409": errorResponse(
              "A crawl is already queued or running (crawl_in_progress), or every enabled provider has used its daily limit (daily_limit_reached, details lists each provider)",
            ),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/crawl/runs": {
        get: {
          tags: ["Crawl (admin)"],
          summary: "Crawl runs, newest first",
          security: adminSecurity,
          parameters: queryParameters(runsQuerySchema),
          responses: {
            "200": { description: "A page of runs", content: jsonContent(ref("RunPage")) },
            "400": errorResponse("Invalid query parameters"),
            "401": unauthorized,
            "403": forbidden,
            "429": rateLimited,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description:
            "HttpOnly session cookie set by Google sign-in at /sign-in (named __Secure-better-auth.session_token over HTTPS)",
        },
      },
      schemas: {
        Error: toJson(errorSchema),
        JobSearchPage: toJson(jobSearchPageSchema),
        JobDetail: toJson(jobDetailSchema),
        Stats: toJson(statsSchema),
        Me: toJson(meSchema),
        SavedJob: toJson(savedJobSchema),
        SavedJobPage: toJson(savedJobPageSchema),
        SavedJobCreate: toJson(savedJobCreateSchema, "input"),
        SavedJobPatch: toJson(savedJobPatchSchema, "input"),
        CrawlSettings: toJson(crawlSettingsViewSchema),
        CrawlSettingsUpdated: toJson(crawlSettingsUpdatedSchema),
        CrawlSettingsPatch: toJson(crawlSettingsPatchSchema, "input"),
        CrawlRunStarted: toJson(crawlRunStartedSchema),
        RunPage: toJson(runPageSchema),
      },
    },
  };
}

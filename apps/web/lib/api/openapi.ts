import { z } from "zod";
import {
  billingCheckoutSchema,
  billingQuerySchema,
  billingOverviewSchema,
  billingUrlSchema,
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
  importPreviewBodySchema,
  importPreviewResultSchema,
  savedJobCreateSchema,
  savedJobManualSchema,
  savedJobPageSchema,
  savedJobPatchSchema,
  savedJobSchema,
  savedJobsQuerySchema,
  sourceListSchema,
  sourceVisibilityPatchSchema,
  sourceVisibilityResultSchema,
  statsSchema,
  stripeWebhookAckSchema,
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
const notConfigured = errorResponse(
  "Payments are not configured (billing_not_configured): no test-mode STRIPE_SECRET_KEY, or the Stripe prices are missing",
);
const providerError = errorResponse(
  "Stripe rejected or failed the request (billing_provider_error)",
);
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
      title: "Personal Job Tracker API",
      version: "1.0.0",
      description:
        "Public job search endpoints, signed-in endpoints (/me) and admin endpoints for crawl settings and source visibility. Sign in at /sign-in (email and password, or Google): the session is an HttpOnly cookie, so these endpoints are called from the browser (same origin) and need no token. Admin endpoints also need the admin role (an email in ADMIN_EMAILS). State-changing requests from another origin are refused with 403. Reads are limited to 60 requests per minute per IP, admin writes to 10, signed-in writes (saved jobs, billing) to 60, link imports to 20 per hour per user, the Stripe webhook to 300. Every response carries X-RateLimit-Limit, X-RateLimit-Remaining and X-RateLimit-Reset (epoch seconds).",
    },
    servers: [{ url: "/" }],
    tags: [
      { name: "Jobs" },
      { name: "Stats" },
      { name: "Account" },
      { name: "Billing" },
      { name: "Crawl (admin)" },
      { name: "Sources (admin)" },
    ],
    paths: {
      "/api/v1/jobs": {
        get: {
          tags: ["Jobs"],
          summary: "Search jobs, one row per de-duplicated cluster",
          description:
            "The result depends on who is asking. Postings from sources an admin has hidden are left out for signed-out visitors and non-admin users: they are not listed, counted or used as the representative of a cluster. Admins see everything, with hidden sources flagged. Responses are sent with Cache-Control: private, no-store and Vary: Cookie.",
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
          description:
            "Non-admins only receive the listings from sources that are shown on the public site. A cluster that has none returns 404, the same as an unknown id.",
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
          description:
            "Counts only cover sources shown on the public site, unless the caller is an admin.",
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
          description: "Supporter status and payments are on GET /api/v1/me/billing.",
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
      "/api/v1/me/saved-jobs/manual": {
        post: {
          tags: ["Account"],
          summary: "Add a job by hand or from an import preview",
          description:
            "Creates a job that is not linked to a listing. origin is manual (default) or imported (the form was filled from an import preview); crawled cannot be chosen. At most 1000 saved jobs per user (409 saved_jobs_limit).",
          security: userSecurity,
          requestBody: { required: true, content: jsonContent(ref("SavedJobManualCreate")) },
          responses: {
            "201": { description: "Created", content: jsonContent(ref("SavedJob")) },
            "400": errorResponse("Invalid body"),
            "401": unauthorized,
            "403": crossSite,
            "409": errorResponse("The 1000 saved jobs limit is reached (saved_jobs_limit)"),
            "429": rateLimited,
          },
        },
      },
      "/api/v1/me/saved-jobs/import-preview": {
        post: {
          tags: ["Account"],
          summary: "Read a job posting from a link, without saving it",
          description:
            "Server-side fetch of a public job page. Greenhouse and Lever links use their public APIs; other pages are read for schema.org JobPosting data. LinkedIn and Indeed are not read (reason unsupported_site). Only http/https on the default ports, never private addresses; at most 3 redirects, 8 seconds, 2 MB. Always answers 200 with ok true and a job, or ok false and a reason. Limited to 20 requests per hour per user.",
          security: userSecurity,
          requestBody: { required: true, content: jsonContent(ref("ImportPreviewRequest")) },
          responses: {
            "200": {
              description: "A preview, or the reason none could be made",
              content: jsonContent(ref("ImportPreviewResult")),
            },
            "400": errorResponse("Invalid body"),
            "401": unauthorized,
            "403": crossSite,
            "429": rateLimited,
          },
        },
      },
      "/api/v1/me/saved-jobs/{id}": {
        patch: {
          tags: ["Account"],
          summary: "Change a saved job's status, notes or details",
          description:
            "Jobs added by hand or imported can change title, company, location, url, salaryText and appliedAt. Jobs saved from a listing keep those details (400 read_only_fields) but can set appliedAt. Moving a job to applied sets appliedAt to today when it is empty.",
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
      "/api/v1/me/billing": {
        get: {
          tags: ["Billing"],
          summary: "Your subscription status and payment history (newest first)",
          description:
            "Reads the local database only, so it works even when Stripe is not configured. Nothing in the app is locked behind payment.",
          security: userSecurity,
          parameters: queryParameters(billingQuerySchema),
          responses: {
            "200": {
              description: "Billing overview",
              content: jsonContent(ref("BillingOverview")),
            },
            "400": errorResponse("checkout_session is not a cs_test_ session id"),
            "401": unauthorized,
            "429": rateLimited,
          },
        },
      },
      "/api/v1/billing/checkout": {
        post: {
          tags: ["Billing"],
          summary: "Start a Stripe Checkout (test mode) for the subscription or a one-off payment",
          description:
            "Returns a Stripe-hosted URL to redirect the browser to. Success and cancel URLs always point back to the app's own billing page. Use the test card 4242 4242 4242 4242.",
          security: userSecurity,
          requestBody: { required: true, content: jsonContent(ref("BillingCheckout")) },
          responses: {
            "200": { description: "Checkout URL", content: jsonContent(ref("BillingUrl")) },
            "400": errorResponse("Invalid body"),
            "401": unauthorized,
            "403": crossSite,
            "409": errorResponse(
              "Already subscribed (already_subscribed): manage the subscription in the portal instead",
            ),
            "429": rateLimited,
            "502": providerError,
            "503": notConfigured,
          },
        },
      },
      "/api/v1/billing/portal": {
        post: {
          tags: ["Billing"],
          summary: "Open the Stripe Customer Portal to cancel, update the card or see invoices",
          security: userSecurity,
          responses: {
            "200": { description: "Portal URL", content: jsonContent(ref("BillingUrl")) },
            "401": unauthorized,
            "403": crossSite,
            "409": errorResponse(
              "The account has never paid, so there is no Stripe customer (no_customer)",
            ),
            "429": rateLimited,
            "502": providerError,
            "503": notConfigured,
          },
        },
      },
      "/api/v1/webhooks/stripe": {
        post: {
          tags: ["Billing"],
          summary: "Stripe webhook receiver (called by Stripe, not by browsers)",
          description:
            "Public and not covered by the cookie or cross-site checks. The request is authenticated by verifying the Stripe-Signature header over the raw body against STRIPE_WEBHOOK_SECRET. Each event id is processed once: the id is stored in the same database transaction as the changes, so a replay returns 200 with duplicate true and changes nothing, and a failed handler returns 500 so Stripe retries. Handled: checkout.session.completed, customer.subscription.created/updated/deleted, invoice.paid, invoice.payment_failed. Other event types are recorded and acknowledged.",
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object" } } },
          },
          responses: {
            "200": {
              description: "Event accepted (or already processed)",
              content: jsonContent(ref("StripeWebhookAck")),
            },
            "400": errorResponse("Missing or invalid signature"),
            "413": errorResponse("Body larger than 1 MB (payload_too_large)"),
            "429": rateLimited,
            "500": errorResponse("A handler failed; nothing was recorded and Stripe will retry"),
            "503": notConfigured,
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
            "Only the fields you send change. Saving the schedule upserts or removes the BullMQ job scheduler immediately. The cron must have 5 fields and run at most hourly; the timezone is fixed to Europe/London. When the server runs with CRAWL_RUNNER=github the schedule is set in the workflow file and sending schedule is rejected with 400 (schedule_managed_by_workflow).",
          security: adminSecurity,
          requestBody: { required: true, content: jsonContent(ref("CrawlSettingsPatch")) },
          responses: {
            "200": {
              description:
                "Updated settings. scheduleSync is pending when the row was saved but the scheduler sync failed",
              content: jsonContent(ref("CrawlSettingsUpdated")),
            },
            "400": errorResponse(
              "Invalid body, for example a bad cron expression, providers.apify set to true while the Apify connector is not configured (apify_not_configured), or a schedule change while the schedule is managed by the GitHub workflow (schedule_managed_by_workflow)",
            ),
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
          description:
            "With CRAWL_RUNNER=queue (default) the sources are enqueued for the worker. With CRAWL_RUNNER=github the GitHub Actions crawl workflow is started instead; the response has no run ids and the runs appear on /runs within about a minute.",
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
            "503": errorResponse(
              "The queue is unreachable (queue_unavailable), or the GitHub runner is not configured or GitHub rejected the request (github_not_configured, github_dispatch_failed)",
            ),
          },
        },
      },
      "/api/v1/sources": {
        get: {
          tags: ["Sources (admin)"],
          summary: "Every source with its public visibility flag",
          security: adminSecurity,
          responses: {
            "200": { description: "Sources", content: jsonContent(ref("SourceList")) },
            "401": unauthorized,
            "403": forbidden,
            "429": rateLimited,
          },
        },
      },
      "/api/v1/sources/{key}": {
        patch: {
          tags: ["Sources (admin)"],
          summary: "Show or hide a source on the public site",
          description:
            "The only source write endpoint. Hidden sources keep crawling and stay visible to admins; signed-out visitors and non-admin users no longer see their postings.",
          security: adminSecurity,
          parameters: [
            {
              name: "key",
              in: "path",
              required: true,
              schema: { type: "string", example: "reed-software" },
            },
          ],
          requestBody: { required: true, content: jsonContent(ref("SourceVisibilityPatch")) },
          responses: {
            "200": { description: "Updated", content: jsonContent(ref("SourceVisibility")) },
            "400": errorResponse("Invalid key or body"),
            "401": unauthorized,
            "403": forbidden,
            "404": errorResponse("No source with this key (source_not_found)"),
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
            "HttpOnly session cookie set by sign-in at /sign-in (named __Secure-better-auth.session_token over HTTPS)",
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
        SavedJobManualCreate: toJson(savedJobManualSchema, "input"),
        ImportPreviewRequest: toJson(importPreviewBodySchema, "input"),
        ImportPreviewResult: toJson(importPreviewResultSchema),
        BillingCheckout: toJson(billingCheckoutSchema, "input"),
        BillingUrl: toJson(billingUrlSchema),
        BillingOverview: toJson(billingOverviewSchema),
        StripeWebhookAck: toJson(stripeWebhookAckSchema),
        CrawlSettings: toJson(crawlSettingsViewSchema),
        CrawlSettingsUpdated: toJson(crawlSettingsUpdatedSchema),
        CrawlSettingsPatch: toJson(crawlSettingsPatchSchema, "input"),
        CrawlRunStarted: toJson(crawlRunStartedSchema),
        RunPage: toJson(runPageSchema),
        SourceList: toJson(sourceListSchema),
        SourceVisibilityPatch: toJson(sourceVisibilityPatchSchema, "input"),
        SourceVisibility: toJson(sourceVisibilityResultSchema),
      },
    },
  };
}

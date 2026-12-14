import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { requiredRole } from "@/lib/route-access";

const APP = path.resolve(__dirname, "../../app");

const PUBLIC_ROUTES = [
  "/api/auth/[...all]",
  "/api/docs",
  "/api/[...path]",
  "/api/health",
  "/api/v1/jobs",
  "/api/v1/jobs/[clusterId]",
  "/api/v1/openapi.json",
  "/api/v1/stats",
  "/api/v1/webhooks/stripe",
];
const PUBLIC_PAGES = [
  "/",
  "/403",
  "/jobs/[clusterId]",
  "/privacy",
  "/sign-in",
  "/software-engineering",
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function entries(file: "route.ts" | "page.tsx") {
  return walk(APP)
    .filter((f) => path.basename(f) === file)
    .map((f) => {
      const dir = path.dirname(path.relative(APP, f));
      const route = dir === "." ? "/" : `/${dir.split(path.sep).join("/")}`;
      return { route, url: route.replace(/\[[^\]]+\]/g, "1"), source: readFileSync(f, "utf8") };
    });
}

async function matcherPatterns(): Promise<string[]> {
  const source = readFileSync(path.resolve(__dirname, "../../proxy.ts"), "utf8");
  const block = /matcher:\s*\[([\s\S]*?)\]/.exec(source)?.[1] ?? "";
  return [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

function coveredBy(patterns: string[], url: string): boolean {
  return patterns.some((p) => {
    const base = p.replace(/\/:path\*$/, "");
    return url === base || url.startsWith(`${base}/`);
  });
}

async function coveredByAny(url: string): Promise<boolean> {
  return coveredBy(await matcherPatterns(), url);
}

const handlers = (source: string) =>
  [
    ...source.matchAll(/export (?:const|async function|function) (GET|POST|PATCH|PUT|DELETE)\b/g),
  ].map((m) => m[1]!);

describe("every guarded route is covered by the proxy and by an in-route check", () => {
  const routes = entries("route.ts");
  const pages = entries("page.tsx");

  it("finds the route and page files", () => {
    expect(routes.length).toBeGreaterThanOrEqual(12);
    expect(pages.length).toBeGreaterThanOrEqual(6);
  });

  it.each(routes.filter((r) => !PUBLIC_ROUTES.includes(r.route)).map((r) => [r.route, r] as const))(
    "API route %s",
    async (_name, r) => {
      const role = requiredRole(r.url);
      expect(role).not.toBeNull();
      expect(coveredBy(await matcherPatterns(), r.url)).toBe(true);
      const flag = role === "admin" ? "admin: true" : "user: true";
      const guarded = [...r.source.matchAll(/=\s*apiRoute\(\s*\{([^}]*)\}/g)].map((m) => m[1]!);
      expect(handlers(r.source).length).toBeGreaterThan(0);
      expect(guarded).toHaveLength(handlers(r.source).length);
      for (const options of guarded) expect(options).toContain(flag);
      if (role === "user")
        for (const options of guarded) expect(options).not.toContain("admin: true");
    },
  );

  it.each(pages.filter((p) => !PUBLIC_PAGES.includes(p.route)).map((p) => [p.route, p] as const))(
    "page %s",
    async (_name, p) => {
      const role = requiredRole(p.url);
      expect(role).not.toBeNull();
      expect(coveredBy(await matcherPatterns(), p.url)).toBe(true);
      expect(p.source).toContain(role === "admin" ? "requireAdminPage(" : "requireUserPage(");
    },
  );

  it("treats only the allow-listed routes and pages as public", () => {
    for (const r of routes.filter((x) => PUBLIC_ROUTES.includes(x.route))) {
      expect(requiredRole(r.url)).toBeNull();
      expect(r.source).not.toMatch(/admin: true|user: true/);
    }
    for (const p of pages.filter((x) => PUBLIC_PAGES.includes(x.route)))
      expect(requiredRole(p.url)).toBeNull();
  });

  it("reads the viewer on every public job route so results depend on the role", () => {
    for (const route of ["/api/v1/jobs", "/api/v1/jobs/[clusterId]", "/api/v1/stats"]) {
      const r = routes.find((x) => x.route === route)!;
      expect(r.source).toContain("viewer: true");
      expect(r.source).toContain("scopeFor(user?.role)");
      expect(r.source).toContain('export const dynamic = "force-dynamic"');
    }
  });

  it("reads the viewer on every public job list page and fixes the category on the software page", () => {
    const pages = entries("page.tsx");
    for (const route of ["/", "/software-engineering"]) {
      const p = pages.find((x) => x.route === route)!;
      expect(p.source).toContain("scopeFor(user?.role)");
      expect(p.source).toContain("currentUser()");
      expect(p.source).toContain("scope={scope}");
      expect(p.source).toContain('export const dynamic = "force-dynamic"');
    }
    const software = pages.find((x) => x.route === "/software-engineering")!;
    expect(software.source).toContain('fixedCategory="software_engineering"');
    expect(requiredRole(software.url)).toBeNull();
    const view = readFileSync(
      path.resolve(__dirname, "../../components/job-search-view.tsx"),
      "utf8",
    );
    expect(view).toContain("searchJobs(params, scope)");
    expect(view).toContain("CATEGORY_FILTER_OPTIONS");
    expect(view).toContain("showCategory={!fixedCategory}");
  });

  it("renders every page and route that reads jobs per request, never statically", () => {
    const viewerDependent = [
      ...routes.filter((r) => r.source.includes("viewer: true") || r.source.includes("user: true")),
      ...pages.filter((p) => /scopeFor|currentUser|requireUserPage/.test(p.source)),
    ];
    expect(viewerDependent.length).toBeGreaterThan(5);
    for (const entry of viewerDependent)
      expect(entry.source).toContain('export const dynamic = "force-dynamic"');
  });

  it("uses no Next.js data cache anywhere in the app", () => {
    const files = [
      APP,
      path.resolve(__dirname, "../../lib"),
      path.resolve(__dirname, "../../components"),
    ]
      .flatMap(walk)
      .filter((f) => /\.(ts|tsx)$/.test(f));
    const offenders = files.filter((f) =>
      /unstable_cache|["']use cache["']|cacheLife|cacheTag|revalidate\s*=|force-cache|next:\s*\{\s*revalidate/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(offenders).toEqual([]);
    const config = readFileSync(path.resolve(__dirname, "../../next.config.ts"), "utf8");
    expect(config).not.toMatch(/cacheComponents|staleTimes/);
  });

  it("exempts only the Stripe webhook from the cross-site check, and it verifies a signature", async () => {
    const exempt = routes.filter((r) => /csrf:\s*false/.test(r.source)).map((r) => r.route);
    expect(exempt).toEqual(["/api/v1/webhooks/stripe"]);
    const webhook = routes.find((r) => r.route === "/api/v1/webhooks/stripe")!;
    expect(webhook.source).toContain("readTextLimited");
    expect(webhook.source).toContain("stripe-signature");
    expect(requiredRole(webhook.url)).toBeNull();
    await expect(coveredByAny(webhook.url)).resolves.toBe(false);
  });

  it("includes the admin and account routes we know about", () => {
    const names = [...routes, ...pages].map((e) => e.route);
    expect(names).toEqual(
      expect.arrayContaining([
        "/api/v1/crawl/run",
        "/api/v1/crawl/runs",
        "/api/v1/crawl/settings",
        "/api/v1/sources",
        "/api/v1/sources/[key]",
        "/api/v1/me",
        "/api/v1/me/saved-jobs",
        "/api/v1/me/saved-jobs/[id]",
        "/api/v1/me/saved-jobs/manual",
        "/api/v1/me/saved-jobs/import-preview",
        "/api/v1/me/billing",
        "/api/v1/billing/checkout",
        "/api/v1/billing/portal",
        "/sources",
        "/runs",
        "/account/saved",
        "/account/billing",
        "/tracker",
      ]),
    );
  });
});

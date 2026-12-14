import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { APP_CONFIG } from "@ujc/core/config";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  API_CSP,
  BASE_SECURITY_HEADERS,
  DOCS_CSP,
  buildCsp,
  headerRules,
  newNonce,
} from "@/lib/csp";
import { CANONICAL_URL, siteUrl } from "@/lib/site";

describe("buildCsp", () => {
  const prod = buildCsp({ nonce: "abc", dev: false, https: true });
  const dev = buildCsp({ nonce: "abc", dev: true, https: false });
  const directive = (csp: string, name: string) =>
    csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

  it("allows only nonce-marked scripts and styles in production", () => {
    expect(directive(prod, "script-src")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(directive(prod, "style-src")).toBe("style-src 'self' 'nonce-abc'");
    expect(prod).not.toContain("unsafe-eval");
    expect(prod).not.toContain("unsafe-inline");
    expect(prod).toContain("upgrade-insecure-requests");
  });

  it("relaxes only what hot reload needs in development", () => {
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "style-src")).toContain("'unsafe-inline'");
    expect(directive(dev, "connect-src")).toContain("ws://localhost:*");
    expect(dev).not.toContain("upgrade-insecure-requests");
  });

  it("blocks framing, plugins and foreign form posts", () => {
    for (const csp of [prod, dev, API_CSP, DOCS_CSP])
      expect(csp).toContain("frame-ancestors 'none'");
    expect(prod).toContain("object-src 'none'");
    expect(prod).toContain("form-action 'self'");
    expect(prod).toContain("base-uri 'self'");
  });

  it("lets signed-in avatars load from Google", () => {
    expect(directive(prod, "img-src")).toContain("https://*.googleusercontent.com");
  });

  it("adds upgrade-insecure-requests only over HTTPS, whatever the mode", () => {
    expect(buildCsp({ nonce: "a", dev: false, https: false })).not.toContain(
      "upgrade-insecure-requests",
    );
    expect(buildCsp({ nonce: "a", dev: true, https: true })).toContain("upgrade-insecure-requests");
  });

  it("makes a fresh nonce each time", () => {
    expect(newNonce()).not.toBe(newNonce());
    expect(newNonce()).toMatch(/^[A-Za-z0-9+/=]+$/);
  });
});

describe("header rules", () => {
  const rules = headerRules();
  const value = (rule: (typeof rules)[number], key: string) =>
    rule.headers.find((h) => h.key === key)?.value;

  it("sends the base headers on every path", () => {
    const all = rules[0]!;
    expect(all.source).toBe("/:path*");
    expect(value(all, "X-Frame-Options")).toBe("DENY");
    expect(value(all, "X-Content-Type-Options")).toBe("nosniff");
    expect(value(all, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    const permissions = value(all, "Permissions-Policy")!;
    for (const feature of ["camera", "microphone", "geolocation"])
      expect(permissions).toContain(`${feature}=()`);
    expect(BASE_SECURITY_HEADERS.some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });

  it("gives the API a deny-all CSP and the docs viewer its own, listed after so it wins", () => {
    expect(rules[1]!.source).toBe("/api/:path*");
    expect(value(rules[1]!, "Content-Security-Policy")).toBe(API_CSP);
    expect(rules[2]!.source).toBe("/api/docs");
    expect(value(rules[2]!, "Content-Security-Policy")).toBe(DOCS_CSP);
    expect(DOCS_CSP).toContain("script-src 'self' https://cdn.jsdelivr.net");
  });
});

describe("siteUrl, robots and sitemap", () => {
  it("prefers BETTER_AUTH_URL, then the Vercel production domain, then localhost", () => {
    expect(siteUrl({ BETTER_AUTH_URL: "https://jobs.milesnguyen.dev" }).origin).toBe(
      "https://jobs.milesnguyen.dev",
    );
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "jobs.example.dev" }).origin).toBe(
      "https://jobs.example.dev",
    );
    expect(siteUrl({}).origin).toBe("http://localhost:3000");
    expect(siteUrl({ BETTER_AUTH_URL: "not a url" }).origin).toBe("http://localhost:3000");
  });

  it("never returns localhost in production", () => {
    const prod = { VERCEL_ENV: "production" };
    expect(siteUrl({ ...prod }).origin).toBe(CANONICAL_URL);
    expect(siteUrl({ ...prod, BETTER_AUTH_URL: "http://localhost:3000" }).origin).toBe(
      CANONICAL_URL,
    );
    expect(
      siteUrl({ ...prod, BETTER_AUTH_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "x.dev" }).origin,
    ).toBe("https://x.dev");
    expect(siteUrl({ ...prod, BETTER_AUTH_URL: "http://127.0.0.1:3000" }).origin).toBe(
      CANONICAL_URL,
    );
    expect(siteUrl({ VERCEL_ENV: "preview" }).origin).toBe("http://localhost:3000");
  });

  it("renders robots and sitemap per request", async () => {
    for (const file of ["robots", "sitemap"]) {
      const mod = await import(`@/app/${file}`);
      expect(mod.dynamic).toBe("force-dynamic");
    }
  });

  it("lets crawlers index only the home page, plus the preview images", () => {
    const out = robots();
    const rule = Array.isArray(out.rules) ? out.rules[0]! : out.rules;
    expect(rule.userAgent).toBe("*");
    expect(rule.disallow).toBe("/");
    expect(rule.allow).toEqual(expect.arrayContaining(["/$", "/opengraph-image"]));
    expect(out.sitemap).toMatch(/\/sitemap\.xml$/);
  });

  it("lists only the home page in the sitemap", () => {
    const entries = sitemap();
    expect(entries).toHaveLength(1);
    expect(new URL(entries[0]!.url).pathname).toBe("/");
  });
});

describe("numbers the privacy page states", () => {
  it("keeps rate-limit counters for 60 seconds", () => {
    expect(APP_CONFIG.rateLimit.windowMs).toBe(60_000);
    const page = readFileSync(path.resolve(__dirname, "../../app/privacy/page.tsx"), "utf8");
    expect(page).toContain("60 seconds");
  });

  it("leaves the Better Auth session lifetime at its 7-day default", () => {
    const auth = readFileSync(
      path.resolve(__dirname, "../../../../packages/core/src/auth/index.ts"),
      "utf8",
    );
    expect(auth).not.toMatch(/expiresIn|updateAge|cookieCache/);
    const page = readFileSync(path.resolve(__dirname, "../../app/privacy/page.tsx"), "utf8");
    expect(page).toContain("7 days");
  });
});

describe("Google sign-in failures land on the sign-in page", () => {
  const read = (rel: string) => readFileSync(path.resolve(__dirname, rel), "utf8");

  it("sends every auth API error to /sign-in", () => {
    expect(read("../../../../packages/core/src/auth/index.ts")).toMatch(
      /onAPIError:\s*\{\s*errorURL:\s*new URL\("\/sign-in", e\.BETTER_AUTH_URL\)/,
    );
  });

  it("keeps the return page when sign-in is cancelled", () => {
    expect(read("../../components/sign-in-button.tsx")).toContain(
      "errorCallbackURL: `/sign-in?returnTo=${encodeURIComponent(returnTo)}`",
    );
  });

  it("shows a fixed message without echoing the error value", () => {
    const page = read("../../app/sign-in/page.tsx");
    expect(page).toContain("signInErrorNotice(");
    expect(page).not.toMatch(/\{\s*(sp\.error|errorCode)\s*\}/);
  });
});

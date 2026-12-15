export const SITE_NAME = "Personal Job Tracker";
export const SITE_DESCRIPTION =
  "Track your UK job applications on one board, with jobs from several job sites in one place.";
export const CANONICAL_URL = "https://jobs.milesnguyen.dev";
export const PORTFOLIO_URL = "https://milesnguyen.dev";
export const BRAND_GREEN = "#0d7b58";
export const BRAND_GREEN_DARK = "#0b6e4f";

const LOCAL_URL = "http://localhost:3000";

function parseUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function isLocal(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

export function siteUrl(env: Record<string, string | undefined> = process.env): URL {
  const production = env.VERCEL_ENV === "production";
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const candidates = [
    parseUrl(env.BETTER_AUTH_URL?.trim()),
    parseUrl(vercel ? `https://${vercel}` : undefined),
  ];
  const found = candidates.find((u): u is URL => u !== null && !(production && isLocal(u)));
  return found ?? new URL(production ? CANONICAL_URL : LOCAL_URL);
}

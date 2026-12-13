import type { Env } from "../../../env";
import { jobsDefaultProfile } from "./jobs-default";
import type { ApifyProfile } from "./types";

export * from "./types";

export const APIFY_PROFILES: ApifyProfile[] = [jobsDefaultProfile];

export const DEFAULT_APIFY_PROFILE = "jobs-default";

export function findApifyProfile(
  id: string | undefined,
  profiles: ApifyProfile[] = APIFY_PROFILES,
): ApifyProfile | null {
  const wanted = (id?.trim() || DEFAULT_APIFY_PROFILE).toLowerCase();
  return profiles.find((p) => p.id.toLowerCase() === wanted) ?? null;
}

export type ApifyStatus =
  { configured: true; profile: ApifyProfile } | { configured: false; reason: string };

export function apifyStatus(
  env: Pick<Env, "APIFY_TOKEN" | "APIFY_ACTOR_ID"> & { APIFY_PROFILE?: string },
  profiles: ApifyProfile[] = APIFY_PROFILES,
): ApifyStatus {
  const missing = [
    !env.APIFY_TOKEN && "APIFY_TOKEN",
    !env.APIFY_ACTOR_ID && "APIFY_ACTOR_ID",
  ].filter(Boolean);
  if (missing.length)
    return {
      configured: false,
      reason: `Apify connector not configured: set ${missing.join(" and ")}`,
    };
  const profile = findApifyProfile(env.APIFY_PROFILE, profiles);
  if (!profile)
    return {
      configured: false,
      reason: `Apify connector not configured: unknown APIFY_PROFILE "${env.APIFY_PROFILE}"`,
    };
  return { configured: true, profile };
}

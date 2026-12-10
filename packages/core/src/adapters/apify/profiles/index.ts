import type { Env } from "../../../env";
import { jobsDefaultProfile } from "./jobs-default";
import { normaliseActorId, type ApifyProfile } from "./types";

export * from "./types";

export const APIFY_PROFILES: ApifyProfile[] = [jobsDefaultProfile];

export function findApifyProfile(
  actorId: string | undefined,
  profiles: ApifyProfile[] = APIFY_PROFILES,
): ApifyProfile | null {
  if (!actorId) return null;
  const wanted = normaliseActorId(actorId);
  return profiles.find((p) => p.actorIds.some((id) => normaliseActorId(id) === wanted)) ?? null;
}

export type ApifyStatus =
  { configured: true; profile: ApifyProfile } | { configured: false; reason: string };

export function apifyStatus(
  env: Pick<Env, "APIFY_TOKEN" | "APIFY_ACTOR_ID">,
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
  const profile = findApifyProfile(env.APIFY_ACTOR_ID, profiles);
  if (!profile)
    return {
      configured: false,
      reason: "Apify connector not configured: no profile for this Apify actor",
    };
  return { configured: true, profile };
}

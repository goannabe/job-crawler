import { apifyStatus } from "@ujc/core/adapters";
import type { Env } from "@ujc/core/env";

export interface SourceEnvStatus {
  missing: string[];
  remote: boolean;
}

export function sourceEnvStatus(
  requiredEnv: readonly string[],
  vars: Record<string, unknown>,
  runner: "queue" | "github",
): SourceEnvStatus {
  if (runner === "github") return { missing: [], remote: requiredEnv.length > 0 };
  return { missing: requiredEnv.filter((k) => !vars[k]), remote: false };
}

export function apifyConfigured(
  vars: {
    APIFY_TOKEN?: Env["APIFY_TOKEN"];
    APIFY_ACTOR_ID?: Env["APIFY_ACTOR_ID"];
    APIFY_PROFILE?: string;
  },
  runner: "queue" | "github",
): boolean {
  return (
    runner === "github" ||
    apifyStatus({
      APIFY_TOKEN: vars.APIFY_TOKEN,
      APIFY_ACTOR_ID: vars.APIFY_ACTOR_ID,
      APIFY_PROFILE: vars.APIFY_PROFILE,
    }).configured
  );
}

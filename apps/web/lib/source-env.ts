export interface SourceEnvStatus {
  missing: string[];
  remote: boolean;
}

export function sourceEnvStatus(
  type: string,
  requiredEnv: readonly string[],
  vars: Record<string, unknown>,
  runner: "queue" | "github",
): SourceEnvStatus {
  if (runner === "github" && type !== "apify")
    return { missing: [], remote: requiredEnv.length > 0 };
  return { missing: requiredEnv.filter((k) => !vars[k]), remote: false };
}

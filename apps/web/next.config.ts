import { readdirSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { headerRules } from "./lib/csp";

const repoRoot = path.resolve(process.cwd(), "../..");

function latestMigration(): string {
  const dir = path.join(repoRoot, "packages/core/prisma/migrations");
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const latest = names.at(-1);
  if (!latest) throw new Error(`No migrations found in ${dir}`);
  return latest;
}

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  transpilePackages: ["@ujc/core"],
  serverExternalPackages: ["bullmq"],
  experimental: { authInterrupts: true },
  headers: async () => headerRules(),
  env: {
    UJC_EXPECTED_MIGRATION: latestMigration(),
    UJC_BUILD_SHA: process.env.UJC_BUILD_SHA ?? "",
  },
};

export default nextConfig;

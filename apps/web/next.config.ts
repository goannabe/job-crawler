import path from "node:path";
import type { NextConfig } from "next";

const repoRoot = path.resolve(process.cwd(), "../..");

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (Phase 3).
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  // @ujc/core ships TypeScript source; let Next compile it.
  transpilePackages: ["@ujc/core"],
  // Node-only libraries with native/dynamic requires — load them at runtime instead of bundling.
  serverExternalPackages: ["bullmq", "postgres"],
};

export default nextConfig;

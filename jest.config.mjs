const swcTransform = ({ jsx = false } = {}) => [
  "@swc/jest",
  {
    jsc: {
      target: "es2023",
      parser: { syntax: "typescript", tsx: jsx },
      ...(jsx ? { transform: { react: { runtime: "automatic" } } } : {}),
    },
    module: { type: "commonjs" },
  },
];

export const ESM_PACKAGES = [
  "better-auth",
  "@better-auth",
  "better-call",
  "@noble",
  "nanostores",
  "jose",
  "defu",
  "rou3",
  "kysely",
];

const base = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/**/*.test.{ts,tsx}"],
  transformIgnorePatterns: [`/node_modules/(?!(?:${ESM_PACKAGES.join("|")})/)`],
  testPathIgnorePatterns: ["/node_modules/", "/.next/", "\\.integration\\.test\\.ts$"],
  modulePathIgnorePatterns: ["<rootDir>/.next/"],
  moduleFileExtensions: ["ts", "tsx", "js", "mjs", "cjs", "json"],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};

const COVERAGE_EXCLUDE = [
  "!**/*.test.{ts,tsx}",
  "!**/*.d.ts",
  "!**/generated/**",
  "!**/node_modules/**",
  "!**/.next/**",
  "!**/dist/**",
  "!**/test-support/**",
  "!**/integration/**",
];

const config = {
  collectCoverageFrom: [
    "packages/*/src/**/*.ts",
    "apps/worker/src/**/*.ts",
    "scripts/lib/**/*.ts",
    "apps/web/{app,lib,components}/**/*.{ts,tsx}",
    ...COVERAGE_EXCLUDE,
  ],
  coverageDirectory: "<rootDir>/coverage/unit",
  coverageReporters: ["json-summary", "lcov", "text-summary"],
  coverageThreshold: { global: { statements: 48, branches: 40, functions: 41, lines: 48 } },
  projects: [
    {
      ...base,
      displayName: "core",
      rootDir: "<rootDir>/packages/core",
      transform: { "^.+\\.ts$": swcTransform(), "^.+\\.m?js$": swcTransform() },
    },
    {
      ...base,
      displayName: "worker",
      rootDir: "<rootDir>/apps/worker",
      transform: { "^.+\\.ts$": swcTransform(), "^.+\\.m?js$": swcTransform() },
    },
    {
      ...base,
      displayName: "scripts",
      rootDir: "<rootDir>/scripts",
      transform: { "^.+\\.ts$": swcTransform() },
    },
    {
      ...base,
      displayName: "web",
      rootDir: "<rootDir>/apps/web",
      transform: { "^.+\\.tsx?$": swcTransform({ jsx: true }), "^.+\\.m?js$": swcTransform() },
      moduleNameMapper: { ...base.moduleNameMapper, "^@/(.*)$": "<rootDir>/$1" },
    },
  ],
};

export default config;

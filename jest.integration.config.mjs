import { ESM_PACKAGES } from "./jest.config.mjs";

export default {
  rootDir: "packages/core",
  displayName: "integration",
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.integration.test.ts"],
  moduleFileExtensions: ["ts", "js", "mjs", "cjs", "json"],
  transformIgnorePatterns: [`/node_modules/(?!(?:${ESM_PACKAGES.join("|")})/)`],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  globalSetup: "<rootDir>/src/integration/global-setup.ts",
  transform: {
    "^.+\\.(?:ts|m?js)$": [
      "@swc/jest",
      {
        jsc: { target: "es2023", parser: { syntax: "typescript" } },
        module: { type: "commonjs" },
      },
    ],
  },
  collectCoverageFrom: [
    "<rootDir>/src/**/*.ts",
    "!**/*.test.ts",
    "!**/*.d.ts",
    "!**/generated/**",
    "!**/test-support/**",
    "!**/integration/**",
    "!**/import/**",
  ],
  coverageDirectory: "<rootDir>/../../coverage/integration",
  coverageReporters: ["json-summary", "lcov", "text-summary"],
  coverageThreshold: { global: { statements: 65, branches: 53, functions: 64, lines: 69 } },
  maxWorkers: 1,
  testTimeout: 30000,
};

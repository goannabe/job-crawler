export default {
  rootDir: "packages/core",
  displayName: "integration",
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.integration.test.ts"],
  moduleFileExtensions: ["ts", "js", "mjs", "cjs", "json"],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
  globalSetup: "<rootDir>/src/integration/global-setup.ts",
  transform: {
    "^.+\\.ts$": [
      "@swc/jest",
      {
        jsc: { target: "es2023", parser: { syntax: "typescript" } },
        module: { type: "commonjs" },
      },
    ],
  },
  maxWorkers: 1,
  testTimeout: 30000,
};

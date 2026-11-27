// Root Jest config: one project per workspace, so `npm test` runs every workspace's tests.
//
// TypeScript is compiled by SWC (@swc/jest) to CommonJS just for the test run. Jest only treats
// `.ts` files as native ESM when they are listed in `extensionsToTreatAsEsm`, so the
// `"type": "module"` packages run without `--experimental-vm-modules` and `jest.mock` hoisting
// keeps working.

/** @param {{ jsx?: boolean }} [opts] */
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

/** Settings shared by every workspace project. */
const base = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/**/*.test.{ts,tsx}"],
  testPathIgnorePatterns: ["/node_modules/", "/.next/"],
  // The Next.js build output contains a copy of package.json files; keep it out of the module map.
  modulePathIgnorePatterns: ["<rootDir>/.next/"],
  moduleFileExtensions: ["ts", "tsx", "js", "mjs", "cjs", "json"],
  // Allow ESM-style relative imports with a `.js` extension (`./foo.js` -> `./foo.ts`).
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};

/** @type {import('jest').Config} */
const config = {
  projects: [
    {
      ...base,
      displayName: "core",
      rootDir: "<rootDir>/packages/core",
      transform: { "^.+\\.ts$": swcTransform() },
    },
    {
      ...base,
      displayName: "worker",
      rootDir: "<rootDir>/apps/worker",
      transform: { "^.+\\.ts$": swcTransform() },
    },
    {
      ...base,
      displayName: "web",
      rootDir: "<rootDir>/apps/web",
      transform: { "^.+\\.tsx?$": swcTransform({ jsx: true }) },
      moduleNameMapper: { ...base.moduleNameMapper, "^@/(.*)$": "<rootDir>/$1" },
    },
  ],
};

export default config;

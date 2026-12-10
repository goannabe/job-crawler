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

const base = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/**/*.test.{ts,tsx}"],
  testPathIgnorePatterns: ["/node_modules/", "/.next/", "\\.integration\\.test\\.ts$"],
  modulePathIgnorePatterns: ["<rootDir>/.next/"],
  moduleFileExtensions: ["ts", "tsx", "js", "mjs", "cjs", "json"],
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};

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

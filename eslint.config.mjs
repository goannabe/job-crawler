// One flat config for the whole monorepo. `npm run lint` runs `eslint .` from the repo root.
import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier/flat";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const WEB_FILES = ["apps/web/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"];

export default defineConfig([
  globalIgnores([
    "**/node_modules/",
    "**/.next/",
    "**/out/",
    "**/build/",
    "**/dist/",
    "**/coverage/",
    "**/next-env.d.ts",
  ]),

  // Base rules for every workspace (packages/core, apps/worker, apps/web).
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // Allow intentionally unused args/vars when prefixed with an underscore.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },

  // Next.js app: React, React Hooks, jsx-a11y and Next.js rules (Core Web Vitals preset).
  {
    files: WEB_FILES,
    extends: [nextVitals],
    settings: {
      next: { rootDir: "apps/web/" },
    },
  },

  // Must stay last: turns off stylistic rules that would fight with Prettier.
  prettier,
]);

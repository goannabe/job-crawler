import { build } from "esbuild";

await build({
  entryPoints: { worker: "src/index.ts", seed: "src/seed.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: false,
  minify: false,
  logLevel: "info",
  banner: {
    js: 'import { createRequire as __ujcCreateRequire } from "node:module"; const require = __ujcCreateRequire(import.meta.url);',
  },
});

import { defineConfig } from "vite";
import { resolve } from "node:path";

// GitHub Pages serves this project from a repository subpath
// (https://azitroller.github.io/HEFT/), not a domain root, so the built asset
// URLs need that prefix. NOTE the capital HEFT — the repo is uppercase and
// Pages paths are case-sensitive; "/heft/" 404s.
//
// Applied to `build` only: the dev server stays at "/" so local QA URLs and the
// launch config keep working. Anything that needs the prefix at RUNTIME reads
// `import.meta.env.BASE_URL`, which is "/" in dev and "/HEFT/" in a build.
// Files under public/ are copied verbatim and never rewritten by Vite, so they
// use RELATIVE paths instead and are correct under any base.
const BASE = "/HEFT/";

export default defineConfig(({ command, isPreview }) => ({
  // `npm run preview` gets the base too, so it reproduces the Pages subpath
  // exactly and the deploy can be verified locally before pushing.
  base: command === "build" || isPreview ? BASE : "/",
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        // Netlify Forms' success target — must be a real built page
        thanks: resolve(__dirname, "thanks.html"),
        sandbox: resolve(__dirname, "sandbox.html"),
        specimen01: resolve(__dirname, "specimen-01.html"),
        specimen02: resolve(__dirname, "specimen-02.html"),
        specimen03: resolve(__dirname, "specimen-03.html"),
      },
    },
  },
}));

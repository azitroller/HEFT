import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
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
});

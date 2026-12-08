import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// SA-SIMRS-0010 v1.1 — SPA statis. TANPA server FE di produksi:
// blok nginx sentral menyerve dist dan mem-proxy /v1 ke simrs-backend:4000.
// Proxy ini HANYA untuk smoketest dev (bun run dev).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src")
    }
  },
  server: {
    port: 3050,
    host: "0.0.0.0",
    proxy: {
      "/v1": {
        // Default exact sesuai SA; override HANYA untuk smoketest lokal bila BE
        // berjalan di container (bukan published ke localhost).
        target: process.env.SIMRS_DEV_PROXY_TARGET ?? "http://localhost:4000",
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false
  }
});

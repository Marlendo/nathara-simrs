import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  outputFileTracingRoot: rootDir,
  eslint: {
    // Lint dijalankan di CI; jangan blokir image Docker production.
    ignoreDuringBuilds: true
  },
  // [routing SSO] Browser memanggil /v1/* di domain yang sama (lib/api.ts → origin/v1).
  // Reverse-proxy sentral meneruskan /v1 ke frontend, jadi frontend yang harus
  // mem-proxy ke backend (network staging-shared) — BUKAN redirect ke /login.
  // Nilai di-bake saat next build: default memakai service name compose `backend`.
  async rewrites() {
    const internalApi = (process.env.INTERNAL_API_URL ?? "http://backend:4000").replace(/\/+$/, "");
    return {
      beforeFiles: [
        {
          source: "/v1/:path*",
          destination: `${internalApi}/v1/:path*`
        }
      ]
    };
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com"
      }
    ]
  }
};

export default nextConfig;


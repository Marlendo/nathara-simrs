/**
 * @file layout.tsx
 * @path apps/frontend/src/app/layout.tsx
 * @description Layout route /layout.tsx: shell navigasi dan auth guard client.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";

import "./globals.css";
import { Providers } from "./providers";

const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: "Nathara SIMRS",
  description: "Sistem Informasi Manajemen Rumah Sakit",
  manifest: "/manifest.webmanifest",
  // Referensi eksplisit agar browser tidak melakukan probe /favicon.ico yang 404
  // (aset statis tetap public/favicon.ico + public/icon.svg).
  icons: {
    icon: ["/favicon.ico", { url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/favicon.ico"
  }
};

// Next.js 15: themeColor di metadata sudah deprecated — pindah ke viewport
// agar tidak ada warning di konsol saat halaman publik dirender.
export const viewport: Viewport = {
  themeColor: "#0f766e"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className={`${manrope.className} min-h-screen antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}


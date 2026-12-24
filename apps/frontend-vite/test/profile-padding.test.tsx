/**
 * @file profile-padding.test.tsx — [DEV-SIMRS-0057] regresi padding halaman
 *   `/dashboard/profile` ("Akun Saya") sesuai pola `PageContainer` (DEV-0052).
 * @description Murni (tanpa browser/secret/PII). Memastikan state loading,
 *   error, dan konten utama dibungkus root container standar.
 */
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { AuthUser } from "../src/lib/types";
import DashboardProfilePage from "../src/routes/dashboard-profile";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const EXPECTED_ROOT_CLASS = "mx-auto w-full space-y-6 px-4 py-6 md:px-6 max-w-[1600px]";

const ME: AuthUser = {
  id: "u.padding.invalid",
  email: "padding@example.invalid",
  name: "Profile Padding",
  status: "ACTIVE",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["hospitals.read"],
  hospitalId: "h.invalid"
};

function renderWithProfile(data: unknown): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (data !== undefined) client.setQueryData(["internal-profile"], data);
  client.setQueryData(["internal-sessions"], []);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DashboardProfilePage />
    </QueryClientProvider>
  );
}

describe("DEV-SIMRS-0057 — /dashboard/profile memakai PageContainer standar", () => {
  it("sumber memakai PageContainer untuk loading, error, dan konten utama", () => {
    const page = read("../src/routes/dashboard-profile.tsx");
    expect(page).toContain('import { PageContainer, PageHeader } from "@/components/shared/page";');
    expect(page.match(/<PageContainer>/g)?.length).toBe(3);
    expect(page.match(/<\/PageContainer>/g)?.length).toBe(3);
    expect(page).not.toContain('<div className="space-y-6">');
  });

  it("root container pada state loading, error, dan konten utama memiliki padding standar", () => {
    for (const [label, data, marker] of [
      ["loading", undefined, "Memuat profil Anda..."],
      ["error", null, "Profil internal gagal dimuat. Muat ulang halaman."],
      ["konten utama", ME, "Akun Saya"]
    ] as const) {
      const html = renderWithProfile(data);
      expect(html, label).toContain(`class="${EXPECTED_ROOT_CLASS}"`);
      expect(html, label).toContain(marker);
    }
  });
});

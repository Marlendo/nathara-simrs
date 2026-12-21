/**
 * SA-SIMRS-0025 — regresi /admin 429 storm (frontend).
 * Runner: bun test apps/frontend-vite/test/admin-throttle-429.test.ts
 *
 * Murni: tanpa DOM/fetch nyata/secret/PII. Bukti executable untuk:
 * (1) 4xx (429/401/403) TIDAK di-retry React Query, Retry-After dihormati;
 * (2) auth-me satu sumber; (3) menu & guard /admin menolak principal internal.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { decideAdminAreaAccess } from "../src/lib/admin-separation";
import {
  canShowAdminNav,
  canShowHospitalAdminNav
} from "../src/lib/dashboard-routes";
import { filterAdminNavGroups, LEGACY_NAV_GROUPS } from "../src/lib/shell/navigation";
import {
  parseRetryAfter,
  queryRetryDelay,
  retryAfterMs,
  shouldRetryQuery
} from "../src/lib/query-retry";
import type { AuthUser } from "../src/lib/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function httpError(status: number, retryAfter?: string): unknown {
  return {
    isAxiosError: true,
    response: {
      status,
      headers: retryAfter ? { "retry-after": retryAfter } : {}
    }
  };
}

function user(roles: string[], ssoPrincipal?: AuthUser["ssoPrincipal"]): AuthUser {
  return {
    id: "u.invalid",
    email: "u@example.invalid",
    name: "U",
    status: "ACTIVE",
    roles,
    permissions: [],
    ssoPrincipal
  };
}

const SSO_ADMIN = user(["SYSTEM_ADMIN"], "ADMIN_SSO");
const SSO_STANDARD = user(["DOCTOR"], "STANDARD");
const INTERNAL = user(["HOSPITAL_ADMIN"]);

describe("SA-0025 — kebijakan retry QueryClient", () => {
  it("429/401/403/404 tidak di-retry (termasuk failureCount=0)", () => {
    for (const status of [429, 401, 403, 404]) {
      expect(shouldRetryQuery(0, httpError(status))).toBe(false);
      expect(shouldRetryQuery(2, httpError(status))).toBe(false);
    }
  });

  it("error non-4xx hanya 1 retry", () => {
    expect(shouldRetryQuery(0, httpError(500))).toBe(true);
    expect(shouldRetryQuery(1, httpError(503))).toBe(false);
    expect(shouldRetryQuery(0, new Error("jaringan"))).toBe(true);
    expect(shouldRetryQuery(1, new Error("jaringan"))).toBe(false);
  });

  it("Retry-After (detik / HTTP-date) dipakai sebagai delay", () => {
    expect(parseRetryAfter("7")).toBe(7000);
    expect(retryAfterMs(httpError(429, "7"))).toBe(7000);
    expect(queryRetryDelay(0, httpError(503, "2"))).toBe(2000);
    // HTTP-date dengan `now` tetap → deterministik (tanpa skew jam).
    const fixedNow = 1_700_000_000_000;
    expect(parseRetryAfter(new Date(fixedNow + 3000).toUTCString(), fixedNow)).toBe(3000);
  });

  it("tanpa Retry-After tetap backoff ringan; batas 60 detik", () => {
    expect(queryRetryDelay(0)).toBe(1000);
    expect(queryRetryDelay(3)).toBe(5000);
    expect(queryRetryDelay(0, httpError(503, "999"))).toBe(60_000);
  });

  it("QueryClient memasang policy global, bukan query per halaman", () => {
    const providers = read("../src/providers.tsx");
    expect(providers).toContain("retry: shouldRetryQuery");
    expect(providers).toContain("retryDelay: queryRetryDelay");
    expect(providers).toContain("staleTime: 30_000");
    expect(providers).toContain("refetchOnWindowFocus: false");
  });
});

describe("SA-0025 — satu sumber auth-me", () => {
  it("4 pemanggil memakai useAuthMe; admin tidak lagi memakai fetchMe axios", () => {
    const files = [
      "../src/routes/layouts/app-layout.tsx",
      "../src/components/dashboard-shell.tsx",
      "../src/routes/dashboard.tsx",
      "../src/routes/admin.tsx"
    ];
    for (const file of files) {
      expect(read(file), file).toContain("useAuthMe");
    }
    const admin = read("../src/routes/admin.tsx");
    expect(admin).not.toContain("fetchMe");
    expect(admin).not.toContain('queryKey: ["auth-me"]');
    const hook = read("../src/lib/use-auth-me.ts");
    expect(hook).toContain("staleTime: 60_000");
    expect(hook).toContain("retry: false");
    expect(hook).toContain("fetchActiveSession(ssoOnly)");
  });
});

describe("SA-0025 — area /admin: menu & guard", () => {
  it("putusan guard: SSO admin masuk, internal → /hospital-admin, non-kanonik → 403", () => {
    expect(decideAdminAreaAccess(SSO_ADMIN, null)).toEqual({ action: "allow" });
    expect(decideAdminAreaAccess(SSO_ADMIN, INTERNAL)).toEqual({ action: "allow" });
    expect(decideAdminAreaAccess(null, INTERNAL)).toEqual({
      action: "redirect-hospital-admin"
    });
    expect(decideAdminAreaAccess(SSO_STANDARD, null)).toEqual({ action: "deny-403" });
    expect(decideAdminAreaAccess(null, null)).toEqual({
      action: "redirect-login",
      error: "session-invalid"
    });
  });

  it("menu Pengguna & Peran hilang untuk principal internal", () => {
    expect(canShowAdminNav("ADMIN_SSO")).toBe(true);
    expect(canShowAdminNav("STANDARD")).toBe(false);
    expect(canShowAdminNav(undefined)).toBe(false);
    // Pemisahan lama /hospital-admin tidak berubah.
    expect(canShowHospitalAdminNav("ADMIN_SSO")).toBe(false);
    expect(canShowHospitalAdminNav(undefined)).toBe(true);

    const hidden = filterAdminNavGroups(LEGACY_NAV_GROUPS, false);
    expect(hidden.every((g) => g.items.every((i) => !i.url.startsWith("/admin")))).toBe(true);
    expect(hidden.some((g) => g.title === "Administrasi")).toBe(false);
    expect(hidden.some((g) => g.title === "Operasional")).toBe(true);
    const shown = filterAdminNavGroups(LEGACY_NAV_GROUPS, true);
    expect(shown.some((g) => g.items.some((i) => i.url === "/admin"))).toBe(true);
  });

  it("router memasang guard sebelum komponen admin di-mount", () => {
    const router = read("../src/router.tsx");
    expect(router.match(/requireAdminSession\(location\)/g) ?? []).toHaveLength(3);
    expect(router).toContain('redirect({ to: "/hospital-admin" })');
    const layout = read("../src/routes/layouts/app-layout.tsx");
    expect(layout).toContain("filterAdminNavGroups");
    expect(layout).toContain("canShowAdminNav");
  });

  it("429 dari ensureSession membawa Retry-After untuk kartu cooldown", () => {
    const api = read("../src/lib/api.ts");
    expect(api).toContain("parseRetryAfter(res.headers?.get?.(\"retry-after\")");
    expect(api).toContain("new SessionHttpError(429");
    expect(read("../src/components/session-cooldown-card.tsx")).toContain("retryAfterMs");
  });
});

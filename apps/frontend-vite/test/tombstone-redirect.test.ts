/**
 * @file tombstone-redirect.test.ts — [SA-SIMRS-0026 / FASE A] tombstone
 *   `/hospital-admin/*` principal-aware + AT negatif DOCTOR bookmark.
 * @description Murni (tanpa DOM/fetch/secret/PII).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import {
  mapLegacyHospitalAdminPath,
  resolveLegacyDecision
} from "../src/lib/nav/legacy-redirects";
import { canAccessEntry, NAV_BY_ID } from "../src/lib/nav/registry";
import type { AuthUser } from "../src/lib/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function user(permissions: string[], ssoPrincipal?: AuthUser["ssoPrincipal"], roles: string[] = []): AuthUser {
  return {
    id: "u.invalid",
    email: "u@example.invalid",
    name: "U",
    status: "ACTIVE",
    roles,
    permissions,
    ssoPrincipal
  };
}

const HA = user(["users.read"], undefined, ["HOSPITAL_ADMIN"]);
const DOCTOR = user(["patients.read"], undefined, ["DOCTOR"]);
const ADMIN_SSO = user(["*"], "ADMIN_SSO", ["SYSTEM_ADMIN"]);
const SSO_STANDARD = user([], "STANDARD", ["DOCTOR"]);

describe("SA-0026 §7 — peta path lama", () => {
  it("16 path lama dipetakan ke target baru (tidak ada /hospital-admin)", () => {
    const table: Record<string, string> = {
      "": "/dashboard",
      settings: "/dashboard/profile",
      staff: "/dashboard/staff",
      departments: "/dashboard/departments",
      "reports/daily": "/dashboard/reports/daily",
      visits: "/dashboard/visits",
      "visits/abc": "/dashboard/visits/abc",
      "visits/abc/closure": "/dashboard/visits/abc/closure",
      "visits/abc/resume": "/dashboard/visits/abc/resume",
      rooms: "/dashboard/rooms",
      occupancy: "/dashboard/occupancy",
      guarantors: "/dashboard/guarantors",
      quality: "/dashboard/quality",
      analytics: "/dashboard/analytics",
      etl: "/system-admin/etl",
      "role-matrix": "/system-admin/role-matrix"
    };
    for (const [legacy, target] of Object.entries(table)) {
      expect(mapLegacyHospitalAdminPath(legacy), legacy).toBe(target);
      expect(target.startsWith("/hospital-admin")).toBe(false);
    }
  });

  it("path tidak dikenal / kosong → /dashboard", () => {
    expect(mapLegacyHospitalAdminPath("unknown/page")).toBe("/dashboard");
    expect(mapLegacyHospitalAdminPath("/")).toBe("/dashboard");
  });
});

describe("SA-0026 §7 — putusan per principal", () => {
  it("tanpa sesi → /login dengan next aman + error session-invalid", () => {
    const decision = resolveLegacyDecision("/dashboard/staff", null, "tab=x");
    expect(decision).toEqual({ action: "login", next: "/dashboard/staff?tab=x" });
    // F-4: open-redirect tetap ditolak saat next dibungkus safeNext.
    expect(resolveLegacyDecision("//evil.tld/x", null)).toEqual({
      action: "login",
      next: "/dashboard"
    });
  });

  it("ADMIN_SSO → /system-admin; target /system-admin/* dipertahankan", () => {
    expect(resolveLegacyDecision("/dashboard/visits", ADMIN_SSO)).toEqual({ action: "system-admin" });
    expect(resolveLegacyDecision("/system-admin/etl", ADMIN_SSO)).toEqual({
      action: "redirect",
      to: "/system-admin/etl"
    });
  });

  it("SSO non-kanonis → /403 (default deny, tidak lanjut ke internal)", () => {
    expect(resolveLegacyDecision("/dashboard/staff", SSO_STANDARD)).toEqual({ action: "deny-403" });
  });

  it("internal → path baru; querystring dipertahankan router via search:true", () => {
    expect(resolveLegacyDecision("/dashboard/staff", HA)).toEqual({
      action: "redirect",
      to: "/dashboard/staff"
    });
    const tombstone = read("../src/routes/legacy-hospital-admin.tsx");
    expect(tombstone).toContain("search: true");
    expect(tombstone.match(/throw redirect\(/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("AT negatif: DOCTOR bookmark /hospital-admin/staff → target lalu guard /403", () => {
    const target = mapLegacyHospitalAdminPath("staff");
    const decision = resolveLegacyDecision(target, DOCTOR);
    expect(decision).toEqual({ action: "redirect", to: "/dashboard/staff" });
    // Guard halaman tujuan menolak DOCTOR (door internal + users.read).
    expect(canAccessEntry(DOCTOR, NAV_BY_ID["staff"])).toBe(false);
  });

  it("ADMIN_SSO bookmark /hospital-admin/etl → /system-admin/etl", () => {
    const target = mapLegacyHospitalAdminPath("etl");
    expect(resolveLegacyDecision(target, ADMIN_SSO)).toEqual({
      action: "redirect",
      to: "/system-admin/etl"
    });
  });
});

describe("SA-0026 — tombstone tidak merender halaman lama", () => {
  const tombstone = read("../src/routes/legacy-hospital-admin.tsx");

  it("TIDAK mengimpor layout/halaman lama", () => {
    expect(tombstone).not.toContain("HospitalAdminLayout");
    expect(tombstone).not.toContain("hospital-admin-staff");
    expect(tombstone).not.toContain("hospital-admin-visits");
    expect(tombstone).toContain("legacyHospitalAdminBeforeLoad");
  });

  it("memakai ensureActiveSession + penanganan 403/503/429", () => {
    expect(tombstone).toContain("ensureActiveSession()");
    expect(tombstone).toContain('to: "/403"');
    expect(tombstone).toContain('to: "/maintenance"');
    expect(tombstone).toContain("error.status === 429");
  });
});

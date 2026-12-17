/**
 * @file admin-separation.test.ts — [DEV-SIMRS-0031] bukti keputusan human
 *   2026-12-17: SYSTEM_ADMIN (ADMIN_SSO) DILARANG /hospital-admin/*, default
 *   landing SSO = /system-admin; internal HOSPITAL_ADMIN tetap masuk.
 * @path apps/frontend-vite/test/admin-separation.test.ts
 * @description Test murni (tanpa DOM/fetch/secret). Menjaga override matriks
 *   F1 §2.2 tanpa melonggarkan /system-admin untuk principal internal.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { decideHospitalAdminAccess } from "../src/lib/admin-separation";
import {
  canAccessPath,
  canShowHospitalAdminNav,
  isHospitalAdminPrincipal
} from "../src/lib/dashboard-routes";
import { safeNext, ssoSafeNext } from "../src/lib/sso/pkce";
import type { AuthUser } from "../src/lib/types";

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
const INTERNAL_HOSPITAL_ADMIN = user(["HOSPITAL_ADMIN"]);
const INTERNAL_DOCTOR = user(["DOCTOR"]);

describe("DEV-0031 — resolver pasca-login SSO", () => {
  it("default (tanpa next) dan /dashboard → /system-admin", () => {
    expect(ssoSafeNext("")).toBe("/system-admin");
    expect(ssoSafeNext(null)).toBe("/system-admin");
    expect(ssoSafeNext("/dashboard")).toBe("/system-admin");
    expect(ssoSafeNext("/")).toBe("/system-admin");
  });

  it("next ke area rumah sakit diganti /system-admin (semua kedalaman)", () => {
    expect(ssoSafeNext("/hospital-admin")).toBe("/system-admin");
    expect(ssoSafeNext("/hospital-admin/visits")).toBe("/system-admin");
    expect(ssoSafeNext("/hospital-admin/visits/abc/closure?tab=x")).toBe("/system-admin");
  });

  it("area yang diizinkan tetap dipakai; open-redirect tetap ditolak", () => {
    expect(ssoSafeNext("/system-admin/users")).toBe("/system-admin/users");
    expect(ssoSafeNext("/admin/activity-log")).toBe("/admin/activity-log");
    expect(ssoSafeNext("/patients")).toBe("/patients");
    expect(ssoSafeNext("//evil.tld/x")).toBe("/system-admin");
    expect(ssoSafeNext("https://evil.tld/x")).toBe("/system-admin");
    expect(ssoSafeNext("/dashboard/../evil")).toBe("/system-admin");
  });

  it("regresi: safeNext jalur internal TIDAK diubah", () => {
    expect(safeNext("/hospital-admin/visits")).toBe("/hospital-admin/visits");
    expect(safeNext("")).toBe("/dashboard");
    expect(safeNext("/system-admin/settings?tab=x")).toBe("/system-admin/settings?tab=x");
  });
});

describe("DEV-0031 — putusan guard /hospital-admin/*", () => {
  it("ADMIN_SSO (tanpa/internal lain) dipantulkan ke /system-admin, bukan 403", () => {
    expect(decideHospitalAdminAccess(SSO_ADMIN, null)).toEqual({
      action: "redirect-system-admin"
    });
    // Dua cookie: SSO deterministik menang (F1 R3/R4) → tetap pantul.
    expect(decideHospitalAdminAccess(SSO_ADMIN, INTERNAL_HOSPITAL_ADMIN)).toEqual({
      action: "redirect-system-admin"
    });
  });

  it("internal HOSPITAL_ADMIN tetap masuk", () => {
    expect(decideHospitalAdminAccess(null, INTERNAL_HOSPITAL_ADMIN)).toEqual({
      action: "allow-internal"
    });
  });

  it("default deny: internal tanpa peran / role reserved / tanpa sesi", () => {
    expect(decideHospitalAdminAccess(null, INTERNAL_DOCTOR)).toEqual({ action: "deny-403" });
    expect(decideHospitalAdminAccess(null, user(["HOSPITAL_ADMIN", "SYSTEM_ADMIN"]))).toEqual({
      action: "deny-403"
    });
    expect(decideHospitalAdminAccess(null, null)).toEqual({
      action: "redirect-login",
      error: "session-invalid"
    });
  });

  it("sesi SSO non-kanonis tidak jadi jalan masuk internal", () => {
    expect(decideHospitalAdminAccess(user(["SYSTEM_ADMIN"], "STANDARD"), INTERNAL_HOSPITAL_ADMIN)).toEqual({
      action: "deny-403"
    });
  });
});

describe("DEV-0031 — principal & sidebar", () => {
  it("ADMIN_SSO tidak pernah dianggap HOSPITAL_ADMIN walau roles lokal memuatnya", () => {
    expect(isHospitalAdminPrincipal(["HOSPITAL_ADMIN"], "ADMIN_SSO")).toBe(false);
    expect(isHospitalAdminPrincipal(["HOSPITAL_ADMIN", "SYSTEM_ADMIN"])).toBe(false);
    expect(isHospitalAdminPrincipal(["HOSPITAL_ADMIN"])).toBe(true);
    expect(isHospitalAdminPrincipal([])).toBe(false);
    expect(isHospitalAdminPrincipal(null)).toBe(false);
  });

  it("item nav RS disembunyikan dari ADMIN_SSO; internal tetap tampil", () => {
    expect(canShowHospitalAdminNav("ADMIN_SSO")).toBe(false);
    expect(canShowHospitalAdminNav("STANDARD")).toBe(true);
    expect(canShowHospitalAdminNav()).toBe(true);
  });
});

describe("DEV-0031 — override matriks F1 §2.2 (canAccessPath)", () => {
  it("area RS tertutup untuk ADMIN_SSO kanonis, termasuk canonicalAdmin=true", () => {
    expect(canAccessPath(["SYSTEM_ADMIN"], "/hospital-admin", true)).toBe(false);
    expect(canAccessPath(["SYSTEM_ADMIN"], "/hospital-admin/visits/abc", true)).toBe(false);
  });

  it("internal HOSPITAL_ADMIN tetap lolos area RS", () => {
    expect(canAccessPath(["HOSPITAL_ADMIN"], "/hospital-admin")).toBe(true);
    expect(canAccessPath(["HOSPITAL_ADMIN"], "/hospital-admin/staff")).toBe(true);
    expect(canAccessPath(["DOCTOR"], "/hospital-admin")).toBe(false);
  });

  it("TIDAK melonggarkan /system-admin untuk internal; SSO tetap lolos", () => {
    expect(canAccessPath(["HOSPITAL_ADMIN"], "/system-admin")).toBe(false);
    expect(canAccessPath(["HOSPITAL_ADMIN"], "/admin")).toBe(false);
    expect(canAccessPath(["SYSTEM_ADMIN"], "/system-admin", true)).toBe(true);
    expect(canAccessPath(["SYSTEM_ADMIN"], "/system-admin", false)).toBe(true);
  });
});

describe("DEV-0031 — wiring guard & resolver (scan statis)", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("layout RS memakai guard khusus; /system-admin tetap SSO-only", () => {
    const router = read("../src/router.tsx");
    expect(router).toContain("requireHospitalAdminSession(location)");
    expect(router).toContain("requireSsoSession(location)");
    expect(router).toContain("path: \"hospital-admin\"");
    expect(router).toContain("throw redirect({ to: \"/system-admin\" });");
  });

  it("PKCE initiate + callback memakai ssoSafeNext", () => {
    const pkce = read("../src/lib/sso/pkce.ts");
    expect(pkce).toContain("ssoSafeNext(rawNext)");
    expect(pkce).toContain("ssoSafeNext(store.getItem(KEY_NEXT)");
  });

  it("nav shell meneruskan ssoPrincipal ke getNavItems", () => {
    const shell = read("../src/components/dashboard-shell.tsx");
    expect(shell).toContain("getNavItems(prefix, me.data.roles, me.data.ssoPrincipal)");
  });
});

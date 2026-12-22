/**
 * @file admin-separation.test.ts — [SA-SIMRS-0026 / FASE A] putusan area admin.
 * @description Test murni: `/admin/*` SSO-only, internal dipantulkan ke
 *   `/dashboard` (bukan area RS yang sudah dihapus). Tombstone diuji terpisah
 *   di `tombstone-redirect.test.ts`.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { decideAdminAreaAccess } from "../src/lib/admin-separation";
import { canShowAdminNav } from "../src/lib/dashboard-routes";
import { safeNext, ssoSafeNext } from "../src/lib/sso/pkce";
import type { AuthUser } from "../src/lib/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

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
const INTERNAL = user(["HOSPITAL_ADMIN"]);

describe("SA-0026 — resolver pasca-login SSO", () => {
  it("landing default ADMIN_SSO tetap /system-admin (walaupun /dashboard door any)", () => {
    expect(ssoSafeNext("")).toBe("/system-admin");
    expect(ssoSafeNext(null)).toBe("/system-admin");
    expect(ssoSafeNext("/dashboard")).toBe("/system-admin");
    expect(ssoSafeNext("/")).toBe("/system-admin");
  });

  it("next lama /hospital-admin/* tetap dipantulkan ke /system-admin", () => {
    expect(ssoSafeNext("/hospital-admin/visits")).toBe("/system-admin");
    expect(ssoSafeNext("/hospital-admin/staff?tab=x")).toBe("/system-admin");
  });

  it("area yang diizinkan tetap dipakai; open-redirect ditolak", () => {
    expect(ssoSafeNext("/system-admin/users")).toBe("/system-admin/users");
    expect(ssoSafeNext("/admin/activity-log")).toBe("/admin/activity-log");
    expect(ssoSafeNext("//evil.tld/x")).toBe("/system-admin");
    expect(ssoSafeNext("/dashboard/../evil")).toBe("/system-admin");
  });

  it("safeNext jalur internal tidak dilonggarkan", () => {
    expect(safeNext("/hospital-admin/visits")).toBe("/hospital-admin/visits");
    expect(safeNext("")).toBe("/dashboard");
  });
});

describe("SA-0026 — guard /admin/*", () => {
  it("SSO admin masuk; internal → /dashboard; non-kanonik → 403", () => {
    expect(decideAdminAreaAccess(SSO_ADMIN, null)).toEqual({ action: "allow" });
    expect(decideAdminAreaAccess(SSO_ADMIN, INTERNAL)).toEqual({ action: "allow" });
    expect(decideAdminAreaAccess(null, INTERNAL)).toEqual({ action: "redirect-dashboard" });
    expect(decideAdminAreaAccess(user(["DOCTOR"], "STANDARD"), null)).toEqual({ action: "deny-403" });
    expect(decideAdminAreaAccess(null, null)).toEqual({
      action: "redirect-login",
      error: "session-invalid"
    });
  });

  it("menu /admin hanya untuk ADMIN_SSO", () => {
    expect(canShowAdminNav("ADMIN_SSO")).toBe(true);
    expect(canShowAdminNav("STANDARD")).toBe(false);
    expect(canShowAdminNav()).toBe(false);
  });

  it("router memasang requireAdminSession sebelum komponen admin di-mount", () => {
    const router = read("../src/router.tsx");
    expect(router.match(/requireAdminSession\(location\)/g) ?? []).toHaveLength(3);
    expect(router).toContain('redirect({ to: "/dashboard" })');
  });
});

describe("SA-0026 — wiring nav registry di app-layout", () => {
  const layout = read("../src/routes/layouts/app-layout.tsx");
  it("sidebar memakai buildNavGroups(me) dari registry (bukan filter lama)", () => {
    expect(layout).toContain("buildNavGroups");
    expect(layout).not.toContain("filterAdminNavGroups");
    expect(layout).not.toContain("canShowAdminNav");
  });
});

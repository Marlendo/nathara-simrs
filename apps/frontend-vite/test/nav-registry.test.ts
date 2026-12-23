/**
 * @file nav-registry.test.ts — [SA-SIMRS-0026 / FASE A] SSOT nav + guard.
 * @description Murni (tanpa DOM/fetch/secret/PII). Menjaga addendum 1ac39e8 F-1:
 *   field `phase` DIPAKAI canAccessEntry/buildNavGroups/test, registry FASE A
 *   hanya berisi entri phase="A", dan wildcard `*` TIDAK membuka door internal.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import {
  ACTIVE_PHASE,
  buildNavGroups,
  canAccessEntry,
  hasPermission,
  INTERNAL_NAV_ENTRIES,
  NAV_BY_ID,
  NAV_REGISTRY,
  type NavEntry
} from "../src/lib/nav/registry";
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

const HA_PERMS = [
  "users.read", "users.write", "departments.read", "departments.write",
  "patients.read", "patients.write", "doctors.read", "doctors.write",
  "appointments.read", "appointments.write", "queues.read", "queues.write",
  "visits.read", "billing.read", "billing.write", "billing.export",
  "medicines.read", "laboratory.read", "radiology.read", "pharmacy.read",
  "reports.read", "reports.export", "audit.read", "audit.export",
  "hospitals.read", "files.read", "files.write"
];
const DOCTOR_PERMS = [
  "patients.read", "doctors.read", "appointments.read", "appointments.write",
  "queues.read", "visits.read", "visits.write", "medical-records.read",
  "medical-records.write", "pharmacy.read", "medicines.read",
  "laboratory.read", "radiology.read", "files.read"
];

const HA = user(HA_PERMS, undefined, ["HOSPITAL_ADMIN"]);
const DOCTOR = user(DOCTOR_PERMS, undefined, ["DOCTOR"]);
const ADMIN_SSO = user(["*"], "ADMIN_SSO", ["SYSTEM_ADMIN"]);
const SSO_STANDARD = user([], "STANDARD", ["DOCTOR"]);

describe("SA-0026 F-1 — phase WAJIB dipakai", () => {
  it("ACTIVE_PHASE = A dan seluruh registry berphase A", () => {
    expect(ACTIVE_PHASE).toBe("A");
    expect(NAV_REGISTRY.length).toBeGreaterThan(10);
    expect(NAV_REGISTRY.every((entry) => entry.phase === "A")).toBe(true);
  });

  it("canAccessEntry menolak entry phase B/C walau permission wildcard", () => {
    const future: NavEntry = {
      ...NAV_BY_ID["dashboard"],
      id: "future-page",
      href: "/dashboard/visits",
      phase: "B"
    };
    expect(canAccessEntry(ADMIN_SSO, future)).toBe(false);
    expect(canAccessEntry(HA, future)).toBe(false);
    expect(canAccessEntry(HA, { ...future, phase: "C" })).toBe(false);
  });

  it("buildNavGroups tidak pernah menyertakan entri non-A", () => {
    const labels = buildNavGroups(HA).flatMap((group) => group.items.map((item) => item.title));
    expect(labels).not.toContain("Kunjungan (3 Jalur)");
    expect(labels).not.toContain("Ruang & Bed");
    const source = read("../src/lib/nav/registry.ts");
    expect(source).not.toContain('phase: "B"');
    expect(source).not.toContain('phase: "C"');
  });

  it("id/href unik untuk entri yang tampil di sidebar", () => {
    const visible = NAV_REGISTRY.filter((entry) => !entry.hidden);
    expect(new Set(visible.map((e) => e.id)).size).toBe(visible.length);
    expect(new Set(visible.map((e) => e.href)).size).toBe(visible.length);
  });
});

describe("SA-0026 — aturan door & permission", () => {
  it("ADMIN_SSO `*` lolos any/sso tetapi TIDAK membuka internal", () => {
    expect(hasPermission(ADMIN_SSO, "*")).toBe(true);
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["dashboard"])).toBe(true);  // any
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["admin"])).toBe(true);     // sso
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["system-admin"])).toBe(true);
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["staff"])).toBe(false);    // internal
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["profile"])).toBe(false);  // internal
  });

  it("SSO non-kanonis tidak membuka area SSO-only", () => {
    expect(canAccessEntry(SSO_STANDARD, NAV_BY_ID["admin"])).toBe(false);
    expect(canAccessEntry(SSO_STANDARD, NAV_BY_ID["system-admin"])).toBe(false);
    // door `any` memang tidak membedakan principal; kanonisitas diputus lebih
    // awal oleh `requireDoor` (403 dari /v1/auth/me), bukan oleh predicate ini.
    expect(canAccessEntry(SSO_STANDARD, NAV_BY_ID["dashboard"])).toBe(true);
  });

  it("internal HOSPITAL_ADMIN lolos semua entri internal/any FASE A", () => {
    for (const entry of NAV_REGISTRY) {
      if (entry.door === "sso") continue;
      expect(canAccessEntry(HA, entry), entry.id).toBe(true);
    }
  });

  it("DOCTOR hanya subset; Staf/Departemen/Tagihan/Laporan/SSO ditolak", () => {
    expect(canAccessEntry(DOCTOR, NAV_BY_ID["patients"])).toBe(true);
    expect(canAccessEntry(DOCTOR, NAV_BY_ID["profile"])).toBe(true);
    for (const id of ["staff", "departments", "billing", "reports-daily", "admin", "system-admin"]) {
      expect(canAccessEntry(DOCTOR, NAV_BY_ID[id]), id).toBe(false);
    }
  });

  it("default deny untuk entry tak dikenal / permissions kosong", () => {
    expect(canAccessEntry(HA, undefined)).toBe(false);
    expect(canAccessEntry(user([]), NAV_BY_ID["patients"])).toBe(false);
  });

  it("anyOf dipakai bila ada", () => {
    const entry: NavEntry = { ...NAV_BY_ID["dashboard"], id: "anyof", anyOf: ["reports.read", "audit.read"] };
    expect(canAccessEntry(HA, entry)).toBe(true);
    expect(canAccessEntry(DOCTOR, entry)).toBe(false);
  });
});

describe("SA-0026 — sidebar mengikuti guard", () => {
  it("HA melihat 14 item internal/any, TANPA /admin & /system-admin", () => {
    const urls = buildNavGroups(HA).flatMap((g) => g.items.map((i) => i.url));
    expect(urls).toContain("/dashboard/staff");
    expect(urls).toContain("/dashboard/departments");
    expect(urls).toContain("/dashboard/reports/daily");
    expect(urls).toContain("/dashboard/hospital-profile");
    expect(urls).not.toContain("/dashboard/profile"); // F-1: hidden, tetap dijaga requireEntry
    expect(urls.some((u) => u.startsWith("/admin"))).toBe(false);
    expect(urls.some((u) => u.startsWith("/system-admin"))).toBe(false);
  });

  it("DOCTOR tidak melihat halaman tanpa izin", () => {
    const urls = buildNavGroups(DOCTOR).flatMap((g) => g.items.map((i) => i.url));
    expect(urls).toContain("/patients");
    expect(urls).not.toContain("/dashboard/staff");
    expect(urls).not.toContain("/dashboard/departments");
    expect(urls).not.toContain("/billing");
    expect(urls).not.toContain("/dashboard/reports/daily");
    expect(urls).not.toContain("/dashboard/hospital-profile"); // F-2
    expect(urls).not.toContain("/dashboard/profile"); // F-1: hidden
  });

  it("ADMIN_SSO melihat any; internal-only dan sso TIDAK tampil di nav internal", () => {
    const urls = buildNavGroups(ADMIN_SSO).flatMap((g) => g.items.map((i) => i.url));
    expect(urls).toContain("/dashboard");
    expect(urls).not.toContain("/admin");
    expect(urls).not.toContain("/system-admin");
    expect(urls).not.toContain("/dashboard/staff");
    expect(urls).not.toContain("/dashboard/profile");
  });
});

describe("DEV-0043 — registry internal bebas entri sso / cross-link /system-admin", () => {
  const PRINCIPALS = [HA, DOCTOR, ADMIN_SSO, SSO_STANDARD];
  const SSO_URLS = ["/admin", "/admin/activity-log", "/admin/backup", "/system-admin"];

  it("INTERNAL_NAV_ENTRIES tidak mengandung door=sso", () => {
    expect(INTERNAL_NAV_ENTRIES.length).toBeGreaterThan(10);
    expect(INTERNAL_NAV_ENTRIES.every((e) => e.door !== "sso")).toBe(true);
    expect(NAV_REGISTRY.some((e) => e.door === "sso")).toBe(true); // guard SYSTEM_ADMIN
  });

  it("buildNavGroups untuk semua principal TIDAK pernah menyertakan URL sso", () => {
    for (const principal of PRINCIPALS) {
      const urls = buildNavGroups(principal).flatMap((g) => g.items.map((i) => i.url));
      for (const url of SSO_URLS) expect(urls, url).not.toContain(url);
    }
  });

  it("guard route sso tetap memberi SYSTEM_ADMIN akses ke /admin & /system-admin", () => {
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["admin"])).toBe(true);
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["system-admin"])).toBe(true);
    expect(canAccessEntry(HA, NAV_BY_ID["admin"])).toBe(false);
    expect(canAccessEntry(HA, NAV_BY_ID["system-admin"])).toBe(false);
  });

  it("/dashboard tidak cross-link ke /system-admin", () => {
    const dashboard = read("../src/routes/dashboard.tsx");
    expect(dashboard).not.toContain("/system-admin");
    const layout = read("../src/routes/layouts/app-layout.tsx");
    expect(layout).toContain("buildNavGroups");
    expect(layout).not.toContain("/system-admin");
  });
});

describe("SA-0026 — wiring guard route-level (scan statis)", () => {
  const router = read("../src/router.tsx");

  it("setiap halaman /dashboard/* memanggil requireEntry dengan id registry", () => {
    for (const entry of NAV_REGISTRY.filter((e) => e.href.startsWith("/dashboard"))) {
      expect(router, entry.id).toContain(`requireEntry(location, "${entry.id}", context.me)`);
    }
  });

  it("child legacy ber-guard juga memakai requireEntry", () => {
    for (const id of ["appointments", "billing", "doctors", "files", "laboratory", "medicines", "patients", "patients-new", "patients-edit", "queues", "radiology", "admin", "admin-activity-log", "admin-backup"]) {
      expect(router, id).toContain(`requireEntry(location, "${id}", context.me)`);
    }
  });

  it("layout & 16 route /hospital-admin TIDAK ada di router", () => {
    expect(router).not.toContain("HospitalAdminLayout");
    expect(router).not.toContain("hospital-admin-staff");
    expect(router).not.toContain("hospital-admin-visits");
    expect(router).not.toContain("component: () => <HospitalAdminLayout>");
    expect(router).toContain("requireEntry(");
  });

  it("tombstone dipasang dua route (index + splat)", () => {
    expect(router.match(/legacyHospitalAdminBeforeLoad\(location\)/g) ?? []).toHaveLength(2);
  });
});

describe("SA-0027 / sec F-1, F-2 — Profil Rumah Sakit", () => {
  const entry = NAV_BY_ID["hospital-profile"];

  it("entry hospital-profile: door internal, hospitals.read + roles HOSPITAL_ADMIN", () => {
    expect(entry).toBeDefined();
    expect(entry.href).toBe("/dashboard/hospital-profile");
    expect(entry.label).toBe("Profil Rumah Sakit");
    expect(entry.door).toBe("internal");
    expect(entry.permissions).toEqual(["hospitals.read"]);
    expect(entry.roles).toEqual(["HOSPITAL_ADMIN"]);
    expect(entry.phase).toBe("A");
  });

  it("AT-FE-01/02: HA lolos; DOCTOR (bahkan bermock hospitals.read) & ADMIN_SSO ditolak", () => {
    expect(canAccessEntry(HA, entry)).toBe(true);
    expect(canAccessEntry(DOCTOR, entry)).toBe(false);
    expect(canAccessEntry(user([...DOCTOR_PERMS, "hospitals.read"], undefined, ["DOCTOR"]), entry)).toBe(false);
    expect(canAccessEntry(user(["hospitals.read"], "ADMIN_SSO", ["SYSTEM_ADMIN"]), entry)).toBe(false);
    expect(canAccessEntry(ADMIN_SSO, entry)).toBe(false);
  });

  it("AT-FE-03: sidebar HA memuat /dashboard/hospital-profile; DOCTOR tidak", () => {
    const haUrls = buildNavGroups(HA).flatMap((g) => g.items.map((i) => i.url));
    const doctorUrls = buildNavGroups(DOCTOR).flatMap((g) => g.items.map((i) => i.url));
    expect(haUrls).toContain("/dashboard/hospital-profile");
    expect(doctorUrls).not.toContain("/dashboard/hospital-profile");
    expect(haUrls).not.toContain("/dashboard/profile");
    expect(doctorUrls).not.toContain("/dashboard/profile");
  });

  it("F-1: entry profile hidden:true, label Akun Saya, guard tetap aktif", () => {
    const profile = NAV_BY_ID["profile"];
    expect(profile.hidden).toBe(true);
    expect(profile.label).toBe("Akun Saya");
    expect(profile.href).toBe("/dashboard/profile");
    // hidden TIDAK mematikan requireEntry — ganti password/revoke sesi tetap bisa.
    expect(canAccessEntry(HA, profile)).toBe(true);
    expect(canAccessEntry(DOCTOR, profile)).toBe(true);
  });

  it("AT-FE-04: route /dashboard/hospital-profile memakai requireEntry registry", () => {
    const router = read("../src/router.tsx");
    expect(router).toContain('requireEntry(location, "hospital-profile", context.me)');
    expect(router).toContain('path: "dashboard/hospital-profile"');
  });

  it("AT-FE-05: halaman Profil RS memakai endpoint internal + tautan kelola akun, tanpa localStorage", () => {
    const page = read("../src/routes/dashboard-hospital-profile.tsx");
    const api = read("../src/lib/internal-hospital-api.ts");
    expect(page).toContain('"Profil Rumah Sakit"');
    expect(page).toContain("Kelola akun saya");
    expect(page).toContain('to="/dashboard/profile"');
    expect(page).not.toContain("localStorage");
    expect(page).not.toContain("sessionStorage");
    expect(api).toContain('"/v1/auth/internal/hospital"');
    expect(api).toContain("internalMutationHeaders");
    expect(api).not.toContain('"/hospitals"');
    expect(api).not.toContain('"/system/settings"');
  });
});

describe("SA-0028 — staff HOSPITAL_ADMIN (departments dipertahankan sesuai keputusan human)", () => {
  const staff = NAV_BY_ID["staff"];

  it("entry staff: door internal, users.read + roles HOSPITAL_ADMIN; departments tetap ada", () => {
    expect(staff).toBeDefined();
    expect(staff.href).toBe("/dashboard/staff");
    expect(staff.door).toBe("internal");
    expect(staff.permissions).toEqual(["users.read"]);
    expect(staff.roles).toEqual(["HOSPITAL_ADMIN"]);
    expect(NAV_BY_ID["departments"]).toBeDefined();
  });

  it("HA lolos; DOCTOR (bahkan bermock users.read) & ADMIN_SSO ditolak", () => {
    expect(canAccessEntry(HA, staff)).toBe(true);
    expect(canAccessEntry(DOCTOR, staff)).toBe(false);
    expect(canAccessEntry(user([...DOCTOR_PERMS, "users.read"], undefined, ["DOCTOR"]), staff)).toBe(false);
    expect(canAccessEntry(ADMIN_SSO, staff)).toBe(false);
  });

  it("sidebar HA memuat /dashboard/staff DAN /dashboard/departments (dipertahankan)", () => {
    const urls = buildNavGroups(HA).flatMap((g) => g.items.map((i) => i.url));
    expect(urls).toContain("/dashboard/staff");
    expect(urls).toContain("/dashboard/departments");
  });
});

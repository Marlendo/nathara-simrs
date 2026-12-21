/**
 * @file dashboard-routes.ts
 * @path apps/frontend/src/lib/dashboard-routes.ts
 * @description Routing dashboard: resolve path per role, access control path.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { hasPatientRole, hasStaffLoginRole } from "@/lib/role-utils";

const STAFF_ROLES = [
  "NURSE",
  "CASHIER",
  "PHARMACIST",
  "RADIOLOGIST",
  "LAB_ANALYST",
  "RECEPTIONIST"
] as const;

const ROLE_DASHBOARD: Record<string, string> = {
  SYSTEM_ADMIN: "/system-admin",
  HOSPITAL_ADMIN: "/hospital-admin",
  DOCTOR: "/doctor",
  NURSE: "/staff",
  CASHIER: "/staff",
  PHARMACIST: "/staff",
  RADIOLOGIST: "/staff",
  LAB_ANALYST: "/staff",
  RECEPTIONIST: "/staff",
  PATIENT: "/patient",
  // legacy v1 keys
  admin: "/system-admin",
  doctor: "/doctor",
  staff: "/staff",
  pharmacy: "/staff",
  radiology: "/staff",
  lab: "/staff",
  cashier: "/staff",
  patient: "/patient"
};

// Peran bisa undefined saat sesi belum ada / gagal (401) — jangan pernah
// meneruskan nilai itu ke array method (.some/.includes).
function safeRoles(roles: readonly string[] | null | undefined): readonly string[] {
  return Array.isArray(roles) ? roles : [];
}

export function resolveDashboardPath(roles: readonly string[] | null | undefined): string {
  const list = safeRoles(roles);
  const priority = [
    "SYSTEM_ADMIN",
    "admin",
    "HOSPITAL_ADMIN",
    "DOCTOR",
    "doctor",
    ...STAFF_ROLES,
    "staff",
    "pharmacy",
    "radiology",
    "lab",
    "cashier",
    "PATIENT",
    "patient"
  ];

  for (const role of priority) {
    if (list.includes(role) && ROLE_DASHBOARD[role]) {
      return ROLE_DASHBOARD[role];
    }
  }
  return "/login";
}

export function isStaffRole(roles: readonly string[] | null | undefined): boolean {
  const list = safeRoles(roles);
  return list.some((r) => STAFF_ROLES.includes(r as (typeof STAFF_ROLES)[number]) || r === "staff");
}

function isSystemAdmin(roles: readonly string[]): boolean {
  return roles.includes("SYSTEM_ADMIN") || roles.includes("admin");
}

/**
 * [DEV-SIMRS-0031 — override keputusan human 2026-12-17]
 * `/hospital-admin/*` HANYA untuk principal INTERNAL dengan `Role.key=HOSPITAL_ADMIN`.
 * `ADMIN_SSO` (principal SSO kanonis) DITOLAK — dipantulkan ke `/system-admin` oleh
 * router guard, BUKAN 403 umum. Role `SYSTEM_ADMIN`/alias `admin` juga reserved
 * (BE menolaknya di pintu internal, kontrak F1 §5) → default deny di FE.
 *
 * Flag `ssoPrincipal` HANYA berasal dari `/v1/auth/me` (BE), TIDAK ditebak dari
 * `roles` lokal — menjaga invariant I2: akun internal tidak pernah `ADMIN_SSO`.
 */
export function isHospitalAdminPrincipal(
  roles: readonly string[] | null | undefined,
  ssoPrincipal?: "ADMIN_SSO" | "STANDARD"
): boolean {
  if (ssoPrincipal === "ADMIN_SSO") return false;
  const list = safeRoles(roles);
  if (isSystemAdmin(list)) return false;
  return list.includes("HOSPITAL_ADMIN");
}

/** [DEV-SIMRS-0031] Item nav area rumah sakit disembunyikan dari ADMIN_SSO. */
export function canShowHospitalAdminNav(
  ssoPrincipal?: "ADMIN_SSO" | "STANDARD"
): boolean {
  return ssoPrincipal !== "ADMIN_SSO";
}

/**
 * [SA-SIMRS-0025] Menu `/admin` (legacy AppLayout) HANYA untuk ADMIN_SSO.
 * Principal internal — termasuk HOSPITAL_ADMIN — tidak melihatnya; guard router
 * juga memantulkan internal ke `/hospital-admin` sebelum endpoint data dipanggil.
 * Flag berasal dari `/v1/auth/me`, bukan tebakan dari roles lokal.
 */
export function canShowAdminNav(ssoPrincipal?: "ADMIN_SSO" | "STANDARD"): boolean {
  return ssoPrincipal === "ADMIN_SSO";
}

export function canAccessPath(
  roles: readonly string[] | null | undefined,
  pathname: string,
  canonicalAdmin = false
): boolean {
  const list = safeRoles(roles);
  if (pathname.startsWith("/patient") || pathname.startsWith("/portal")) {
    return hasPatientRole(list);
  }

  // [DEV-SIMRS-0031] Dicek SEBELUM short-circuit admin: area rumah sakit tetap
  // tertutup walau principal SSO kanonis (canonicalAdmin=true). Ini meng-override
  // matriks F1 §2.2 yang memberi ADMIN_SSO akses penuh — keputusan human berlaku.
  if (pathname.startsWith("/hospital-admin")) {
    return !canonicalAdmin && isHospitalAdminPrincipal(list);
  }

  // DEV-SIMRS-0023: principal ADMIN_SSO kanonis (role=admin + scope=SIMRS yang
  // sudah divalidasi guard BE) di-short-circuit PermissionsGuard → akses penuh
  // di area sistem/klinis. Flag HANYA berasal dari /v1/auth/me.ssoPrincipal.
  // TIDAK melonggarkan /system-admin untuk principal internal (lihat cabang di bawah).
  if (canonicalAdmin || isSystemAdmin(list)) {
    return true;
  }

  if (pathname.startsWith("/system-admin") || pathname.startsWith("/admin")) {
    return false;
  }

  if (pathname.startsWith("/doctor")) {
    return list.includes("DOCTOR") || list.includes("doctor");
  }

  if (pathname.startsWith("/staff")) {
    return isStaffRole(list) || hasStaffLoginRole(list);
  }

  if (pathname.startsWith("/dashboard") || pathname.startsWith("/(app)")) {
    return hasStaffLoginRole(list);
  }

  return true;
}

export function resolveLoginPath(
  roles: readonly string[] | null | undefined,
  options?: { preferPatient?: boolean }
): string {
  if (hasPatientRole(roles) && !hasStaffLoginRole(roles)) {
    return "/patient-login";
  }
  if (options?.preferPatient) {
    return "/patient-login";
  }
  return "/login";
}

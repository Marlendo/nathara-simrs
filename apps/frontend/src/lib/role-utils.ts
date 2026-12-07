/**
 * @file role-utils.ts
 * @path apps/frontend/src/lib/role-utils.ts
 * @description Utilitas role: deteksi patient/staff/admin.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

const ROLE_PATIENT = "PATIENT";

const STAFF_LOGIN_ROLES = new Set([
  "SYSTEM_ADMIN",
  "HOSPITAL_ADMIN",
  "DOCTOR",
  "NURSE",
  "CASHIER",
  "PHARMACIST",
  "RADIOLOGIST",
  "LAB_ANALYST",
  "RECEPTIONIST",
  "admin",
  "doctor",
  "staff",
  "pharmacy",
  "radiology",
  "lab",
  "cashier"
]);

export function normalizeRoleKey(role: string): string {
  return role.trim().toUpperCase();
}

// Data peran bisa belum ada/error saat komponen render (pre-login / 401).
// Normalisasi di satu titik agar tidak ada `.some` pada `undefined`.
function safeRoles(roles: readonly string[] | null | undefined): readonly string[] {
  return Array.isArray(roles) ? roles : [];
}

export function hasPatientRole(roles: readonly string[] | null | undefined): boolean {
  return safeRoles(roles).some((role) => normalizeRoleKey(role) === ROLE_PATIENT);
}

export function hasStaffLoginRole(roles: readonly string[] | null | undefined): boolean {
  return safeRoles(roles).some(
    (role) => STAFF_LOGIN_ROLES.has(role) || STAFF_LOGIN_ROLES.has(normalizeRoleKey(role))
  );
}

export function isPatientOnlyUser(roles: readonly string[] | null | undefined): boolean {
  return hasPatientRole(roles) && !hasStaffLoginRole(roles);
}

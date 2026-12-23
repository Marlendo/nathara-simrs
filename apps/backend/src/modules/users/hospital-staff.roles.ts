/**
 * @file hospital-staff.roles.ts
 * @path apps/backend/src/modules/users/hospital-staff.roles.ts
 * @description Kode backend modul users.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { authError } from "../auth/internal-auth.errors";

export const HOSPITAL_ASSIGNABLE_ROLES = [
  "DOCTOR",
  "NURSE",
  "CASHIER",
  "PHARMACIST",
  "RADIOLOGIST",
  "LAB_ANALYST",
  "RECEPTIONIST"
] as const;

export const HOSPITAL_PROTECTED_ROLES = ["PATIENT", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"] as const;

/** [SA-SIMRS-0030 / D10] 4 role yang DILARANG diberikan lewat pintu internal. */
export const HOSPITAL_DENIED_ASSIGN_ROLES = new Set([
  "SYSTEM_ADMIN",
  "ADMIN",
  "HOSPITAL_ADMIN",
  "PATIENT"
]);

/** [SA-SIMRS-0030 / D10] Satu-satunya normalisasi role key (create + update). */
export function normalizeRoleKey(roleKey: string): string {
  return roleKey.trim().toUpperCase();
}

/**
 * [SA-SIMRS-0030 / D10] Helper validasi BERSAMA create + update.
 * Mengembalikan role key ternormalisasi yang PAKAI untuk lookup DB dan audit,
 * sehingga aturan tidak drift antara validasi, query, dan metadata.
 * Reserved 4 role → 403 role-reserved; di luar 7 allow-list → 400.
 */
export function assertHospitalAssignableRoleKeys(roleKeys: string[]): string[] {
  const normalized = roleKeys.map(normalizeRoleKey);
  if (normalized.some((key) => HOSPITAL_DENIED_ASSIGN_ROLES.has(key))) throw authError.roleReserved();
  if (normalized.some((key) => !(HOSPITAL_ASSIGNABLE_ROLES as readonly string[]).includes(key))) {
    throw authError.validationFailed("Peran tidak dikenal");
  }
  return [...new Set(normalized)];
}

export type HospitalAssignableRole = (typeof HOSPITAL_ASSIGNABLE_ROLES)[number];

export function isHospitalAssignableRole(roleKey: string): boolean {
  return (HOSPITAL_ASSIGNABLE_ROLES as readonly string[]).includes(roleKey);
}

export function filterHospitalAssignableRoles(roleKeys: string[]): string[] {
  return roleKeys.filter(isHospitalAssignableRole);
}

export function hasPatientRoleKey(roleKeys: string[]): boolean {
  return roleKeys.some((key) => key.toUpperCase() === "PATIENT");
}

export function shouldPreserveRolesForHospitalAdmin(targetRoleKeys: string[]): boolean {
  return targetRoleKeys.some((key) =>
    (HOSPITAL_PROTECTED_ROLES as readonly string[]).includes(key)
  );
}

/**
 * @file sso-role-policy.ts
 * @path apps/backend/src/modules/auth/sso-role-policy.ts
 * @description [SA-SIMRS-0024] Kebijakan peran untuk SEMUA jalur tulis SSO
 *   (`/admin/users/invite`, `POST/PUT /users`): HANYA `HOSPITAL_ADMIN`.
 *   Reserved {SYSTEM_ADMIN, ADMIN} ditolak eksplisit (403), bukan dianggap
 *   peran biasa. Normalisasi case-insensitive + dedupe.
 * @see plan/sec_simrs_0024_hospital_admin_defaults.md catatan L2 (unconditional)
 */

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";

import { normalizeRoleKey } from "./auth-role.util";
import { authError } from "./internal-auth.errors";

export const SSO_ASSIGNABLE_ROLE_KEY = "HOSPITAL_ADMIN";

/**
 * Jalankan SEBELUM cabang `isSystemAdmin` — tanpa ini admin SSO masih bisa
 * menyusupkan peran klinis/reserved lewat `/users`.
 */
export function normalizeSsoRoleKeys(
  roleKeys: string[] | undefined,
  opts: { allowEmpty?: boolean } = {}
): string[] | undefined {
  if (roleKeys === undefined) return undefined;
  const normalized = [...new Set(roleKeys.map(normalizeRoleKey).filter(Boolean))];
  if (normalized.some((key) => RESERVED_INTERNAL_ROLE_KEYS.has(key))) throw authError.roleReserved();
  if (normalized.length > 1 || (normalized.length === 1 && normalized[0] !== SSO_ASSIGNABLE_ROLE_KEY)) {
    throw authError.roleNotAssignable();
  }
  if (normalized.length === 0 && !opts.allowEmpty) throw authError.roleRequired();
  return normalized;
}

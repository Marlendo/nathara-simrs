/**
 * @file hospital-role.defaults.ts
 * @path apps/backend/src/shared/hospital-role/hospital-role.defaults.ts
 * @description [SA-SIMRS-0024] Provisioning ketersediaan peran per RS.
 *   MURNI ADITIF: hanya menambah baris HospitalRole yang belum ada
 *   (PK komposit + skipDuplicates), TIDAK pernah menghidupkan ulang enabled=false.
 *   Role reserved {SYSTEM_ADMIN, ADMIN} dikecualikan case-insensitive.
 * @see plan/sa_simrs_0024_hospital_admin_defaults.md §3 (Lifecycle provisioning)
 */

import type { Prisma } from "@prisma/client";

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { normalizeRoleKey } from "../../modules/auth/auth-role.util";

type HospitalRoleTx = Pick<Prisma.TransactionClient, "hospitalRole" | "role">;

/** Jumlah baris baru yang dibuat (0 bila semua sudah ada / tidak ada role). */
export async function ensureHospitalRoleDefaults(
  tx: HospitalRoleTx,
  hospitalId: string,
  actorId?: string | null
): Promise<number> {
  const roles = await tx.role.findMany({ select: { id: true, key: true } });
  const rows = roles
    .filter((role) => !RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(role.key)))
    .map((role) => ({ hospitalId, roleId: role.id, createdBy: actorId ?? null }));
  if (rows.length === 0) return 0;
  const created = await tx.hospitalRole.createMany({ data: rows, skipDuplicates: true });
  return created.count;
}

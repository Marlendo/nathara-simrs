/**
 * @file hospital-roles.service.ts
 * @path apps/backend/src/modules/auth/hospital-roles.service.ts
 * @description [SA-SIMRS-0024 / P1] Kelola KETERSEDIAAN peran per RS oleh
 *   HOSPITAL_ADMIN. Tenant SELALU dari sesi (`principal.hospitalId`), TIDAK ada
 *   hospitalId di body/query. Toggle memakai filter KOMPOSIT eksplisit
 *   `(hospitalId sesi, roleId)` + 404 bila baris tidak ada (SEC catatan L1).
 *   TANPA grant baru: memakai `users.read`/`users.write` yang sudah dimiliki
 *   HOSPITAL_ADMIN; `RolePermission` tidak disentuh.
 * @see plan/sa_simrs_0024_hospital_admin_defaults.md §5
 */

import { Injectable } from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { HOSPITAL_ASSIGNABLE_ROLES } from "../users/hospital-staff.roles";

import { normalizeRoleKey } from "./auth-role.util";
import { authError } from "./internal-auth.errors";

export type HospitalRoleActor = {
  actorId?: string | null;
  hospitalId?: string | null;
  permissions?: string[];
  ip?: string;
  userAgent?: string;
};

export type HospitalRoleView = {
  id: string;
  key: string;
  name: string;
  enabled: boolean;
  assignable: boolean;
  pinned: boolean;
  assignedCount: number;
};

const PINNED_ROLE_KEY = "HOSPITAL_ADMIN";

@Injectable()
export class HospitalRolesService {
  constructor(private readonly prisma: PrismaService) {}

  private tenant(actor: HospitalRoleActor, permission: "users.read" | "users.write"): string {
    if (!actor.permissions?.includes(permission)) throw authError.insufficientPermissions();
    if (!actor.hospitalId) throw authError.tenantMissing();
    return actor.hospitalId;
  }

  /** Semua role non-reserved milik RS, dengan status ketersediaan + pemakaian. */
  async list(actor: HospitalRoleActor): Promise<HospitalRoleView[]> {
    const hospitalId = this.tenant(actor, "users.read");
    const rows = await this.prisma.hospitalRole.findMany({
      where: { hospitalId },
      include: { role: { select: { id: true, key: true, name: true } } },
      orderBy: { role: { key: "asc" } }
    });
    const assignableIds = new Set(
      (
        await this.prisma.role.findMany({
          where: { key: { in: [...HOSPITAL_ASSIGNABLE_ROLES] } },
          select: { id: true }
        })
      ).map((role) => role.id)
    );
    const grants = await this.prisma.userRole.findMany({
      where: { roleId: { in: rows.map((row) => row.roleId) }, user: { hospitalId } },
      select: { roleId: true }
    });
    const counts = new Map<string, number>();
    for (const grant of grants) counts.set(grant.roleId, (counts.get(grant.roleId) ?? 0) + 1);

    return rows
      .filter((row) => !RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(row.role.key)))
      .sort((a, b) => normalizeRoleKey(a.role.key).localeCompare(normalizeRoleKey(b.role.key)))
      .map((row) => {
        const key = normalizeRoleKey(row.role.key);
        return {
          id: row.role.id,
          key: row.role.key,
          name: row.role.name,
          enabled: row.enabled,
          assignable: assignableIds.has(row.role.id),
          pinned: key === PINNED_ROLE_KEY,
          assignedCount: counts.get(row.roleId) ?? 0
        };
      });
  }

  /**
   * [L1] Satu baris RS milik sesi dicek LEWAT KUNCI KOMPOSIT. `updateMany`
   * DILARANG memakai `{ roleId }` saja (role ID bersifat global, ada di banyak RS).
   */
  async setEnabled(roleId: string, enabled: boolean, actor: HospitalRoleActor) {
    const hospitalId = this.tenant(actor, "users.write");
    if (typeof enabled !== "boolean") throw authError.validationFailed("enabled wajib boolean");

    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      select: { id: true, key: true }
    });
    if (!role) throw authError.roleNotFound();
    const key = normalizeRoleKey(role.key);
    if (RESERVED_INTERNAL_ROLE_KEYS.has(key)) throw authError.roleReserved();

    const existing = await this.prisma.hospitalRole.findUnique({
      where: { hospitalId_roleId: { hospitalId, roleId } },
      select: { enabled: true }
    });
    if (!existing) throw authError.roleNotFound();

    if (key === PINNED_ROLE_KEY && !enabled) throw authError.rolePinned();
    if (!enabled) {
      const count = await this.prisma.userRole.count({
        where: { roleId, user: { hospitalId } }
      });
      if (count > 0) throw authError.roleInUse(count);
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hospitalRole.updateMany({
        where: { hospitalId, roleId },
        data: { enabled, updatedBy: actor.actorId ?? null }
      });
      if (updated.count !== 1) throw authError.roleNotFound();
      await tx.auditLog.create({
        data: {
          action: AuditAction.ROLE_CHANGE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "HospitalRole",
          entityId: `${hospitalId}:${roleId}`,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          // Metadata tanpa email/PII.
          metadata: {
            op: "hospital-role-toggle",
            roleKey: role.key,
            hospitalId,
            enabled
          } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
    });

    return { ok: true, enabled };
  }
}

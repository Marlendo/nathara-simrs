/**
 * @file admin-roles.service.ts
 * @path apps/backend/src/modules/admin/admin-roles.service.ts
 * @description [F4] Master peran + assignment permission (RolePermission).
 *   Default deny: hanya permission yang eksplisit diberikan yang aktif.
 *   Role reserved {SYSTEM_ADMIN, admin} milik principal SSO — TIDAK boleh
 *   dibuat ulang, diubah, dihapus, ataupun diubah matriks izinnya.
 *   Audit actorId = User.id lokal (bukan sub).
 * @see plan/sa_simrs_0020_f1_contract.md §5, §8
 */

import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { ensureHospitalRoleDefaults } from "../../shared/hospital-role/hospital-role.defaults";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { normalizeRoleKey } from "../auth/auth-role.util";
import { authError, internalAuthError } from "../auth/internal-auth.errors";

import { AdminCreateRoleDto, AdminSetRolePermissionsDto, AdminUpdateRoleDto } from "./dto/admin-role.dto";

type Actor = { actorId?: string | null; ip?: string; userAgent?: string };

@Injectable()
export class AdminRolesService {
  constructor(private readonly prisma: PrismaService) {}

  private assertNotReserved(key: string): void {
    if (RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(key))) throw authError.roleReserved();
  }

  list() {
    return this.prisma.role.findMany({
      orderBy: { key: "asc" },
      include: { permissions: { include: { permission: { select: { id: true, key: true, name: true } } } } }
    });
  }

  async findRole(id: string) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException("Role not found");
    return role;
  }

  async create(input: AdminCreateRoleDto, actor: Actor = {}) {
    const key = normalizeRoleKey(input.key ?? "");
    this.assertNotReserved(key);
    const duplicate = await this.prisma.role.findUnique({ where: { key } });
    if (duplicate) throw internalAuthError(409, "validation-failed", "Kunci peran sudah terdaftar");

    const role = await this.prisma.$transaction(async (tx) => {
      const created = await tx.role.create({
        data: {
          key,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          // Peran yang dibuat admin BUKAN peran sistem bawaan.
          isSystem: false
        }
      });
      // [SA-SIMRS-0024 / AT-1.8] Role baru otomatis tersedia di semua RS.
      const hospitals = await tx.hospital.findMany({ select: { id: true } });
      for (const hospital of hospitals) {
        await ensureHospitalRoleDefaults(tx, hospital.id, actor.actorId ?? null);
      }
      await tx.auditLog.create({
        data: {
          action: AuditAction.ROLE_CHANGE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "Role",
          entityId: created.id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: { op: "role-create", key } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
      return created;
    });
    return role;
  }

  async update(id: string, input: AdminUpdateRoleDto, actor: Actor = {}) {
    const role = await this.findRole(id);
    this.assertNotReserved(role.key);
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.role.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined ? { description: input.description?.trim() || null } : {})
        }
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.ROLE_CHANGE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "Role",
          entityId: id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: { op: "role-update", key: role.key } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
      return row;
    });
    return updated;
  }

  async remove(id: string, actor: Actor = {}) {
    const role = await this.findRole(id);
    this.assertNotReserved(role.key);
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          action: AuditAction.ROLE_CHANGE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "Role",
          entityId: id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: { op: "role-delete", key: role.key } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
    });
    return { id };
  }

  /** Default deny: hapus semua grant, lalu pasang HANYA permission yang disebut. */
  async setPermissions(id: string, input: AdminSetRolePermissionsDto, actor: Actor = {}) {
    const role = await this.findRole(id);
    this.assertNotReserved(role.key);
    const keys = [...new Set((input.permissionKeys ?? []).map((k) => k.trim()).filter(Boolean))];
    const permissions = keys.length
      ? await this.prisma.permission.findMany({ where: { key: { in: keys } }, select: { id: true, key: true } })
      : [];
    if (permissions.length !== keys.length) throw authError.validationFailed("Ada permission yang tidak dikenal");

    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissions.length) {
        await tx.rolePermission.createMany({
          data: permissions.map((permission) => ({ roleId: id, permissionId: permission.id })),
          skipDuplicates: true
        });
      }
      await tx.auditLog.create({
        data: {
          action: AuditAction.ROLE_CHANGE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "Role",
          entityId: id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: { op: "role-permissions", key: role.key, count: permissions.length } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
    });

    return this.prisma.role.findUnique({
      where: { id },
      include: { permissions: { include: { permission: { select: { id: true, key: true, name: true } } } } }
    });
  }
}

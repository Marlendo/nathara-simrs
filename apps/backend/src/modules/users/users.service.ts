/**
 * @file users.service.ts
 * @path apps/backend/src/modules/users/users.service.ts
 * @description Service bisnis users: logika domain & Prisma. Manajemen pengguna staff: CRUD user, assignment role & departemen.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
// [migrasi SSO] bcrypt DIHAPUS — users HANYA mapping SSO, NOL password lokal.
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";

import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import {
  filterHospitalAssignableRoles,
  HOSPITAL_ASSIGNABLE_ROLES,
  shouldPreserveRolesForHospitalAdmin
} from "./hospital-staff.roles";

type UserListItem = {
  id: string;
  email: string;
  name: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  hospitalId?: string | null;
  departmentId?: string | null;
  roles: { role: { id: string; key: string; name: string } }[];
  patientProfile?: {
    id: string;
    mrn: string;
    phone: string | null;
    address: string | null;
    birthDate: Date | null;
  } | null;
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  private toPublicUser(user: UserListItem) {
    const { patientProfile, ...rest } = user;
    return {
      ...rest,
      roles: user.roles.map((r) => r.role),
      patientProfile: patientProfile
        ? {
            ...patientProfile,
            birthDate: patientProfile.birthDate?.toISOString() ?? null
          }
        : null
    };
  }

  async get(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        roles: { select: { role: { select: { id: true, key: true, name: true } } } }
      }
    });
    if (!user) throw new NotFoundException("User not found");
    return this.toPublicUser(user);
  }

  private isSystemAdmin(actor?: JwtPayload): boolean {
    return Boolean(actor?.roles?.includes("SYSTEM_ADMIN") || actor?.roles?.includes("admin"));
  }

  private buildListWhere(actor?: JwtPayload): Prisma.UserWhereInput {
    if (this.isSystemAdmin(actor)) {
      return {};
    }

    const where: Prisma.UserWhereInput = {
      NOT: { roles: { some: { role: { key: "SYSTEM_ADMIN" } } } }
    };

    if (actor?.hospitalId) {
      where.hospitalId = actor.hospitalId;
    }

    return where;
  }

  async list(actor?: JwtPayload) {
    const users = await this.prisma.user.findMany({
      where: this.buildListWhere(actor),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        hospitalId: true,
        departmentId: true,
        createdAt: true,
        updatedAt: true,
        roles: { select: { role: { select: { id: true, key: true, name: true } } } },
        patientProfile: {
          select: { id: true, mrn: true, phone: true, address: true, birthDate: true }
        }
      }
    });
    return users.map((user: UserListItem) => this.toPublicUser(user));
  }

  listAssignableRoles() {
    return this.prisma.role.findMany({
      where: { key: { in: [...HOSPITAL_ASSIGNABLE_ROLES] } },
      select: { key: true, name: true },
      orderBy: { name: "asc" }
    });
  }

  async create(actorId: string | undefined, input: CreateUserDto, actor?: JwtPayload) {
    // [migrasi SSO] password lokal DIHAPUS dari DTO — identitas via SSO supabase_sub.
    let hospitalId: string | null | undefined = input.hospitalId;
    let departmentId = input.departmentId;
    let roleKeys = input.roleKeys;

    if (actor && !this.isSystemAdmin(actor)) {
      // [F4] Admin SSO kanonis = SYSTEM_ADMIN, TIDAK bergantung pada `actor.hospitalId`.
      // Fallback: tenant dari actor bila ada, atau hospital AKTIF pertama.
      if (!hospitalId) {
        const firstActive = await this.prisma.hospital.findFirst({
          where: { status: "ACTIVE" },
          orderBy: { createdAt: "asc" }
        });
        hospitalId = actor.hospitalId ?? firstActive?.id ?? null;
      }
      roleKeys = filterHospitalAssignableRoles(roleKeys ?? []);
      if (roleKeys.length === 0) {
        throw new ForbiddenException("Pilih minimal satu role staff yang valid");
      }
    }

    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        status: "ACTIVE",
        hospitalId,
        departmentId
      }
    });

    if (roleKeys?.length) {
      const roles = await this.prisma.role.findMany({ where: { key: { in: roleKeys } } });
      await this.prisma.userRole.createMany({
        data: roles.map((r: any) => ({ userId: user.id, roleId: r.id })),
        skipDuplicates: true
      });
    }

    await this.audit.create({
      actorId,
      action: AuditAction.USER_CREATE,
      entity: "User",
      entityId: user.id,
      metadata: { email: user.email }
    });

    return this.get(user.id);
  }

  private async assertCanManageUser(actor: JwtPayload | undefined, userId: string) {
    if (!actor || this.isSystemAdmin(actor)) return;

    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { include: { role: true } } }
    });
    if (!target) throw new NotFoundException("User not found");

    const isSystemUser = target.roles.some((r) => r.role.key === "SYSTEM_ADMIN");
    if (isSystemUser) {
      throw new ForbiddenException("Tidak dapat mengubah akun system admin");
    }

    if (actor.hospitalId && target.hospitalId && target.hospitalId !== actor.hospitalId) {
      throw new ForbiddenException("Pengguna berada di luar rumah sakit Anda");
    }
  }

  /** Penulisan field user + role — dipakai jalur biasa dan jalur transaksi RS. */
  private async writeUserFields(
    client: Pick<PrismaService, "user" | "userRole" | "role">,
    id: string,
    data: Prisma.UserUpdateInput,
    roleKeys?: string[]
  ) {
    await client.user.update({ where: { id }, data });
    if (roleKeys) {
      await client.userRole.deleteMany({ where: { userId: id } });
      if (roleKeys.length > 0) {
        const roles = await client.role.findMany({ where: { key: { in: roleKeys } } });
        await client.userRole.createMany({
          data: roles.map((role: any) => ({ userId: id, roleId: role.id })),
          skipDuplicates: true
        });
      }
    }
  }

  async update(actorId: string | undefined, id: string, input: UpdateUserDto, actor?: JwtPayload) {
    await this.assertCanManageUser(actor, id);

    // [Batch 2 / K7] HANYA principal ADMIN_SSO (penanda dari SupabaseSsoGuard)
    // yang boleh mengubah hospitalId. `roles.includes("SYSTEM_ADMIN")` TIDAK
    // dipakai: akun SSO tidak membawa roles lokal (kontrak F1 I2).
    const isAdminSso = actor?.principalKind === "ADMIN_SSO";
    const hospitalChange = input.hospitalId !== undefined;
    if (hospitalChange && !isAdminSso) {
      throw new ForbiddenException("Hanya admin SSO yang dapat memindahkan pengguna antar rumah sakit");
    }

    // [migrasi SSO] password lokal DIHAPUS dari DTO — identitas via SSO supabase_sub.
    let roleKeys = input.roleKeys;

    // Filter role DIPERTAHANKAN persis seperti F4 (termasuk untuk SSO) —
    // K7 hanya mengubah jalur hospitalId, TIDAK melonggarkan assignment role.
    if (actor && !this.isSystemAdmin(actor) && roleKeys !== undefined) {
      const target = await this.prisma.user.findUnique({
        where: { id },
        include: { roles: { include: { role: true } } }
      });
      const targetRoleKeys = target?.roles.map((r) => r.role.key) ?? [];

      if (shouldPreserveRolesForHospitalAdmin(targetRoleKeys)) {
        roleKeys = undefined;
      } else {
        roleKeys = filterHospitalAssignableRoles(roleKeys);
        if ((input.roleKeys?.length ?? 0) > 0 && roleKeys.length === 0) {
          throw new ForbiddenException("Role staff tidak valid untuk rumah sakit ini");
        }
      }
    }

    const data: Prisma.UserUpdateInput = {
      email: input.email,
      name: input.name,
      status: input.status,
      ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      ...(hospitalChange ? { hospitalId: input.hospitalId } : {})
    };

    // Jalur biasa: perilaku F4 dipertahankan (audit melalui AuditLogsService).
    if (!hospitalChange) {
      await this.writeUserFields(this.prisma, id, data, roleKeys);
      await this.audit.create({ actorId, action: AuditAction.USER_UPDATE, entity: "User", entityId: id });
      return this.get(id);
    }

    // Jalur pindah RS: validasi tenant + satu transaksi (user, role, revoke, audit).
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: { supabaseSub: true, hospitalId: true }
    });
    if (!target) throw new NotFoundException("User not found");
    if (target.supabaseSub != null) throw new BadRequestException("Akun SSO tidak punya RS");
    const hospital = input.hospitalId
      ? await this.prisma.hospital.findUnique({ where: { id: input.hospitalId } })
      : null;
    if (!hospital || hospital.status !== "ACTIVE") {
      throw new BadRequestException("Rumah sakit tidak ditemukan atau tidak aktif");
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.writeUserFields(tx as unknown as Pick<PrismaService, "user" | "userRole" | "role">, id, data, roleKeys);
      const revoked = await tx.userSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now }
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.USER_UPDATE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "User",
          entityId: id,
          actorId: actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: {
            changed: ["hospitalId"],
            from: target.hospitalId,
            to: input.hospitalId,
            revokedSessions: revoked.count
          } as Prisma.InputJsonValue
        }
      });
    });

    return this.get(id);
  }

  async remove(actorId: string | undefined, id: string, actor?: JwtPayload) {
    await this.assertCanManageUser(actor, id);
    const existing = await this.findById(id);
    if (!existing) throw new NotFoundException("User not found");
    await this.prisma.user.delete({ where: { id } });
    await this.audit.create({
      actorId,
      action: AuditAction.USER_DELETE,
      entity: "User",
      entityId: id,
      metadata: { email: existing.email }
    });
    return { id };
  }
}


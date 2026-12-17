/**
 * @file users.service.ts
 * @path apps/backend/src/modules/users/users.service.ts
 * @description Service bisnis users: logika domain & Prisma. Manajemen pengguna staff: CRUD user, assignment role & departemen.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
// [migrasi SSO] bcrypt DIHAPUS — users HANYA mapping SSO, NOL password lokal.
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { accountTokenOnce, issueAccountToken, persistAccountToken } from "../auth/account-token";
import { authError } from "../auth/internal-auth.errors";
import { normalizeSsoRoleKeys } from "../auth/sso-role-policy";
import type { JwtPayload } from "../auth/types";

import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import {
  HOSPITAL_ASSIGNABLE_ROLES,
  shouldPreserveRolesForHospitalAdmin
} from "./hospital-staff.roles";

/** Status kredensial — TANPA hash/token/supabaseSub yang dikirim ke klien. */
export type CredentialStatus = "PENDING" | "SET" | "SSO";

/**
 * [SA-SIMRS-0023 / P0] Allow-list respons pintu internal. SENGAJA tanpa
 * `patientProfile`/MRN, `hospitalId`, `passwordHash`, `supabaseSub`, MFA, dan
 * field terenkripsi. Tenant diimplisitkan oleh sesi, bukan dikirim ke klien.
 */
export type InternalStaffListItem = {
  id: string;
  email: string;
  name: string;
  status: string;
  departmentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  roles: Array<{ id: string; key: string; name: string }>;
  credentialStatus: CredentialStatus;
};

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
  // [Batch 2 / A / A-T13] PHI tidak pernah ikut list user — cukup identitas dasar.
  patientProfile?: {
    id: string;
    mrn: string;
  } | null;
  // Dipakai HANYA untuk turunan `credentialStatus`, tidak pernah di-serialize.
  passwordHash?: string | null;
  supabaseSub?: string | null;
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly config: ConfigService
  ) {}

  private appUrl(): string {
    return this.config.get<string>("APP_URL", "https://simrs.nathara.ac.id");
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  private toPublicUser(user: UserListItem) {
    const { patientProfile, passwordHash, supabaseSub, ...rest } = user;
    const credentialStatus: CredentialStatus = supabaseSub ? "SSO" : passwordHash ? "SET" : "PENDING";
    return {
      ...rest,
      credentialStatus,
      roles: user.roles.map((r) => r.role),
      patientProfile: patientProfile ? { id: patientProfile.id, mrn: patientProfile.mrn } : null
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
        // [Batch 2 / C2] Dipilih untuk turunan status, dibuang di toPublicUser.
        passwordHash: true,
        supabaseSub: true,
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
        // [Batch 2 / C2] Dipilih untuk turunan status, dibuang di toPublicUser.
        passwordHash: true,
        supabaseSub: true,
        roles: { select: { role: { select: { id: true, key: true, name: true } } } },
        // [Batch 2 / A / A-T13] HP/alamat/tanggal lahir TIDAK lagi di-select ke list.
        patientProfile: {
          select: { id: true, mrn: true }
        }
      }
    });
    return users.map((user: UserListItem) => this.toPublicUser(user));
  }

  /**
   * [SA-SIMRS-0024 / P1] Tanpa tenant = katalog GLOBAL (pintu `/users`, SSO).
   * Bila dipanggil pintu internal, tenant WAJIB dan hasil difilter oleh
   * `HospitalRole.enabled` milik RS tersebut (role dinonaktifkan hidden).
   */
  async listAssignableRoles(opts: { hospitalId?: string | null; permissions?: string[] } = {}) {
    if (opts.hospitalId) {
      if (!opts.permissions?.includes("users.read")) throw authError.insufficientPermissions();
      const rows = await this.prisma.hospitalRole.findMany({
        where: {
          hospitalId: opts.hospitalId,
          enabled: true,
          role: { key: { in: [...HOSPITAL_ASSIGNABLE_ROLES] } }
        },
        select: { role: { select: { key: true, name: true } } }
      });
      return rows.map((row) => row.role);
    }
    return this.prisma.role.findMany({
      where: { key: { in: [...HOSPITAL_ASSIGNABLE_ROLES] } },
      select: { key: true, name: true },
      orderBy: { name: "asc" }
    });
  }

  /**
   * [SA-SIMRS-0023 / P0] List staf untuk pintu internal HOSPITAL_ADMIN.
   *
   * Kontrak terkunci:
   * - tenant HANYA dari `principal.hospitalId` (dilewatkan controller), TIDAK
   *   dari body/query/header → tidak ada kebocoran lintas-RS;
   * - permission `users.read` dicek ulang di sini untuk kode error stabil;
   * - reserved (SYSTEM_ADMIN/ADMIN) dan PATIENT dikecualikan (PHI tidak ikut);
   * - hash/sub Supabase di-select HANYA untuk turunan `credentialStatus`, lalu
   *   dibuang — tidak pernah masuk payload;
   * - `page`/`limit`/`q` dipakai untuk paginasi + pencarian minimal.
   */
  async listHospitalStaffForInternal(
    hospitalId: string | null,
    opts: { page?: number; limit?: number; q?: string } = {},
    permissions: string[] = []
  ): Promise<InternalStaffListItem[]> {
    if (!permissions.includes("users.read")) throw authError.insufficientPermissions();
    if (!hospitalId) throw authError.tenantMissing();

    // Inline (tanpa import DTO pagination): modul ini di-import test Bun yang
    // tidak bisa mengevaluasi dekorator class-validator pada DTO.
    const safePage = Math.max(1, opts.page ?? 1);
    const safeLimit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const skip = (safePage - 1) * safeLimit;
    const take = safeLimit;
    const q = opts.q?.trim();
    const where: Prisma.UserWhereInput = {
      hospitalId,
      NOT: [
        { roles: { some: { role: { key: { in: ["SYSTEM_ADMIN", "ADMIN"] } } } } },
        { roles: { some: { role: { key: "PATIENT" } } } }
      ],
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" as const } },
              { name: { contains: q, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const users = await this.prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        departmentId: true,
        createdAt: true,
        updatedAt: true,
        // HANYA turunan status — dibuang di bawah (lihat allow-list).
        passwordHash: true,
        supabaseSub: true,
        roles: { select: { role: { select: { id: true, key: true, name: true } } } }
      }
    });

    return users.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
      status: user.status,
      departmentId: user.departmentId,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      roles: user.roles.map((grant) => grant.role),
      credentialStatus: user.supabaseSub ? "SSO" : user.passwordHash ? "SET" : "PENDING"
    }));
  }

  async create(actorId: string | undefined, input: CreateUserDto, actor?: JwtPayload) {
    // [SA-SIMRS-0024 / L2] Kebijakan HOSPITAL_ADMIN-only dijalankan UNCONDITIONAL
    // SEBELUM cabang `isSystemAdmin` — admin SSO TIDAK bisa menyusupkan peran klinis.
    const roleKeys = normalizeSsoRoleKeys(input.roleKeys);
    let hospitalId: string | null | undefined = input.hospitalId;
    const departmentId = input.departmentId;
    // [DEV-0039 / AC-0024] ADMIN_SSO punya `roles` kosong (I2) — `isSystemAdmin`
    // tidak bisa dipakai sebagai penanda admin SSO. Pakai principal kanonis.
    const isAdminSso = actor?.principalKind === "ADMIN_SSO";

    if (roleKeys?.length) {
      if (!hospitalId?.trim()) throw authError.hospitalRequired();
      const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId.trim() } });
      if (!hospital || hospital.status !== "ACTIVE") {
        throw authError.validationFailed("Rumah sakit tidak ditemukan atau tidak aktif");
      }
      hospitalId = hospital.id;
    } else if (isAdminSso && !hospitalId?.trim()) {
      // [DEV-0039] Tanpa roleKeys TIDAK boleh jatuh ke fallback RS aktif pertama.
      // "Tanpa silent default" untuk admin SSO — hospitalId wajib eksplisit.
      throw authError.hospitalRequired("hospitalId wajib untuk ADMIN_SSO");
    } else if (actor && !isAdminSso && !this.isSystemAdmin(actor) && !hospitalId) {
      // Jalur internal staff (non-admin): tenant dari sesi. Fallback lama tetap
      // dipertahankan untuk non-admin (SA-SIMRS-0024:285), BUKAN untuk ADMIN_SSO.
      const firstActive = await this.prisma.hospital.findFirst({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "asc" }
      });
      hospitalId = actor.hospitalId ?? firstActive?.id ?? null;
    }

    // [Batch 2 / C2-a] SATU transaksi: user + role + token aktivasi + audit.
    // passwordHash sengaja null — TIDAK ada password default. Token mentah
    // hanya dikembalikan sekali di response, tidak disimpan/tidak di-log.
    const now = new Date();
    const issued = issueAccountToken(this.appUrl(), "ACTIVATION", now);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          status: "ACTIVE",
          hospitalId,
          departmentId,
          passwordHash: null
        }
      });

      const roles = roleKeys?.length
        ? await tx.role.findMany({ where: { key: { in: roleKeys } }, select: { id: true, key: true } })
        : [];
      if (roles.length) {
        await tx.userRole.createMany({
          data: roles.map((role) => ({ userId: created.id, roleId: role.id })),
          skipDuplicates: true
        });
      }

      await persistAccountToken(tx.userAuthToken, created.id, "ACTIVATION", issued, actorId ?? null);
      await tx.auditLog.create({
        data: {
          action: AuditAction.USER_CREATE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "User",
          entityId: created.id,
          actorId: actorId ?? null,
          status: AuditStatus.SUCCESS,
          // Tanpa email/PII: cukup daftar role + tenant.
          metadata: { roles: roles.map((role) => role.key), hospitalId } as Prisma.InputJsonValue
        }
      });
      return created;
    });

    return { ...(await this.get(user.id)), activation: accountTokenOnce(issued) };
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
    // [SA-SIMRS-0024 / L2] UNCONDITIONAL, sebelum cabang isSystemAdmin —
    // `[]` diperbolehkan (hapus role), selain itu HANYA HOSPITAL_ADMIN.
    const authorizedRoleKeys = normalizeSsoRoleKeys(input.roleKeys, { allowEmpty: true });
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
    let roleKeys = authorizedRoleKeys;

    // Peran tenant wajib terikat RS; tanpa hospitalId → 400 hospital-required.
    if (roleKeys?.length && !hospitalChange) {
      const target = await this.prisma.user.findUnique({
        where: { id },
        select: { hospitalId: true }
      });
      if (!target?.hospitalId) throw authError.hospitalRequired();
    }

    // Preseden F4: peran protected pada target tidak ditimpa actor non-SSO.
    if (actor && !this.isSystemAdmin(actor) && roleKeys !== undefined) {
      const target = await this.prisma.user.findUnique({
        where: { id },
        include: { roles: { include: { role: true } } }
      });
      const targetRoleKeys = target?.roles.map((r) => r.role.key) ?? [];
      if (shouldPreserveRolesForHospitalAdmin(targetRoleKeys)) roleKeys = undefined;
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


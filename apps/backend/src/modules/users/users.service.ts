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
import type { InternalCreateStaffDto } from "../auth/dto/internal-create-staff.dto";
import type { InternalUpdateStaffDto } from "../auth/dto/internal-update-staff.dto";
import { authError, internalAuthError } from "../auth/internal-auth.errors";
import type { JwtPayload } from "../auth/types";

import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import {
  assertHospitalAssignableRoleKeys,
  filterHospitalAssignableRoles,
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

  listAssignableRoles() {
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

  /**
   * [SA-SIMRS-0028 / sec F-1, F-2] Buat staf internal untuk RS sesi
   * (HOSPITAL_ADMIN). JALUR INI SAJA — TIDAK memakai `UsersService.create`
   * (SSO). Tenant SELALU `principal.hospitalId`, `passwordHash: null`, token
   * aktivasi CSPRNG 32 byte (SHA-256 di DB, 24 jam, sekali pakai).
   * Validasi role UNCONDITIONAL: reserved/PATIENT → 403, tak dikenal → 400.
   * User + role + token + audit ditulis dalam SATU transaksi, tanpa PII audit.
   */
  async createStaffForInternal(
    actorId: string,
    hospitalId: string | null,
    input: InternalCreateStaffDto
  ) {
    if (!hospitalId) throw authError.tenantMissing();

    const email = (input.email ?? "").trim().toLowerCase();
    const name = (input.name ?? "").trim();
    const roleKeys = [...new Set((input.roleKeys ?? []).map((key) => key.trim()))];
    if (!email || !name || roleKeys.length === 0) {
      throw authError.validationFailed("Email, nama, dan minimal satu peran wajib diisi");
    }

    // [SA-SIMRS-0030 / D10] Helper bersama: normalisasi sekali untuk validasi, lookup DB, audit.
    const upperRoles = assertHospitalAssignableRoleKeys(roleKeys);

    const duplicate = await this.prisma.user.findUnique({ where: { email } });
    if (duplicate) throw internalAuthError(409, "validation-failed", "Email sudah terdaftar");

    const issued = issueAccountToken(this.appUrl(), "ACTIVATION", new Date());
    const created = await this.prisma.$transaction(async (tx) => {
      const roles = await tx.role.findMany({
        where: { key: { in: upperRoles } },
        select: { id: true, key: true }
      });
      if (roles.length !== upperRoles.length) {
        throw authError.validationFailed("Peran tidak dikenal");
      }

      const user = await tx.user.create({
        data: {
          email,
          name,
          status: "ACTIVE",
          hospitalId,
          passwordHash: null,
          roles: {
            create: roles.map((role) => ({ roleId: role.id, assignedBy: actorId }))
          }
        },
        select: { id: true, email: true, name: true }
      });

      await persistAccountToken(tx.userAuthToken, user.id, "ACTIVATION", issued, actorId);
      await tx.auditLog.create({
        data: {
          action: AuditAction.USER_CREATE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "User",
          entityId: user.id,
          actorId,
          hospitalId,
          status: AuditStatus.SUCCESS,
          // Tanpa email/nama/PII: cukup daftar role + tenant + pintu.
          metadata: {
            roles: roles.map((role) => role.key).sort(),
            hospitalId,
            door: "internal"
          } as Prisma.InputJsonValue
        }
      });
      return { user, roles };
    });

    return {
      id: created.user.id,
      email: created.user.email,
      name: created.user.name,
      roles: created.roles.map((role) => role.key).sort(),
      // Token/link sekali tampil — TIDAK ada hospitalId di response (tenant implisit).
      activation: accountTokenOnce(issued)
    };
  }

  /**
   * [SA-SIMRS-0028 / sec F-2, F-3; SA-SIMRS-0030] Ubah nama/email/status
   * dan/atau SATU role staf RS sesi (replace transaksional).
   * Validasi role UNCONDITIONAL sebelum lookup target: reserved 4 role → 403,
   * tak dikenal → 400, self role edit → 400. Urutan cek target:
   * tenant 404 → reserved 403 → PATIENT 404 → SSO 403 → custom role 403 →
   * self-DISABLED 400 → email bentrok 409.
   * `user.update` + replace `UserRole` + revoke `UserSession` + `auditLog.create`
   * dalam SATU transaksi, audit tanpa PII.
   */
  async updateStaffForInternal(
    actorId: string,
    hospitalId: string | null,
    id: string,
    input: InternalUpdateStaffDto
  ): Promise<InternalStaffListItem> {
    if (!hospitalId) throw authError.tenantMissing();

    // [SA-SIMRS-0030 / D3] Validasi UNCONDITIONAL sebelum lookup target.
    const roleKeyProvided = input.roleKey !== undefined;
    let requestedRoleKey: string | undefined;
    if (roleKeyProvided) {
      if (typeof input.roleKey !== "string") throw authError.validationFailed("Peran tidak valid");
      [requestedRoleKey] = assertHospitalAssignableRoleKeys([input.roleKey]);
    }
    // [SA-SIMRS-0030 / D4] Self role edit ditolak sebelum lookup target.
    if (roleKeyProvided && id === actorId) {
      throw authError.validationFailed("Tidak dapat mengubah peran akun sendiri");
    }

    const data: Prisma.UserUpdateInput = {};
    const changed: string[] = [];
    if (input.name !== undefined) {
      data.name = input.name.trim();
      changed.push("name");
    }
    if (input.email !== undefined) {
      data.email = input.email.trim().toLowerCase();
      changed.push("email");
    }
    if (input.status !== undefined) {
      data.status = input.status;
      changed.push("status");
    }
    // [sec Low / step 6] roleKey dihitung efektif dari perbandingan role set di transaksi.
    if (changed.length === 0 && !roleKeyProvided) throw authError.validationFailed("Tidak ada perubahan");

    const rowSelect = {
      id: true,
      email: true,
      name: true,
      status: true,
      departmentId: true,
      createdAt: true,
      updatedAt: true,
      passwordHash: true,
      supabaseSub: true,
      roles: { select: { role: { select: { id: true, key: true, name: true } } } }
    } as const;

    const updated = await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          hospitalId: true,
          supabaseSub: true,
          passwordHash: true,
          roles: { select: { role: { select: { key: true } } } }
        }
      });
      if (!target || target.hospitalId !== hospitalId) throw new NotFoundException("User not found");

      const targetRoles = target.roles.map((grant) => grant.role.key);
      const reserved = new Set(["SYSTEM_ADMIN", "ADMIN", "HOSPITAL_ADMIN"]);
      if (targetRoles.some((key) => reserved.has(key.toUpperCase()))) throw authError.roleReserved();
      if (targetRoles.some((key) => key.toUpperCase() === "PATIENT")) {
        throw new NotFoundException("User not found");
      }
      if (target.supabaseSub != null) throw authError.ssoAccount();
      // [SA-SIMRS-0030 / D9] Fail-closed untuk role custom/legacy non-assignable.
      if (
        roleKeyProvided &&
        targetRoles.some((key) => !(HOSPITAL_ASSIGNABLE_ROLES as readonly string[]).includes(key))
      ) {
        throw authError.roleReserved();
      }
      if (id === actorId && input.status === "DISABLED") {
        throw authError.validationFailed("Tidak dapat menonaktifkan akun sendiri");
      }
      if (data.email !== undefined) {
        const conflict = await tx.user.findUnique({ where: { email: String(data.email) } });
        if (conflict && conflict.id !== id) {
          throw internalAuthError(409, "validation-failed", "Email sudah terdaftar");
        }
      }

      const previousRoles = [...targetRoles].sort();
      const roleChanged =
        roleKeyProvided &&
        !(previousRoles.length === 1 && previousRoles[0] === requestedRoleKey);
      if (changed.length === 0 && !roleChanged) throw authError.validationFailed("Tidak ada perubahan");

      let revokedSessions = 0;
      if (Object.keys(data).length > 0) {
        await tx.user.update({ where: { id }, data });
      }
      if (roleChanged) {
        const role = await tx.role.findUnique({
          where: { key: requestedRoleKey! },
          select: { id: true, key: true }
        });
        if (!role) throw authError.validationFailed("Peran tidak dikenal");
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({
          data: [{ userId: id, roleId: role.id, assignedBy: actorId }]
        });
        const revoked = await tx.userSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        revokedSessions = revoked.count;
      }

      // Baca state final SETELAH replace role agar response `roles` tepat 1 role baru.
      const row = await tx.user.findUnique({ where: { id }, select: rowSelect });
      if (!row) throw new NotFoundException("User not found");

      // [SA-SIMRS-0030 / D6] Satu audit per request; tanpa nama/email/PII.
      const metadata: Record<string, unknown> = roleChanged
        ? {
            changed: [...changed, "role"],
            from: previousRoles,
            to: requestedRoleKey,
            revokedSessions,
            hospitalId,
            door: "internal"
          }
        : { changed, hospitalId, door: "internal" };

      await tx.auditLog.create({
        data: {
          action: roleChanged ? AuditAction.ROLE_CHANGE : AuditAction.USER_UPDATE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "User",
          entityId: id,
          actorId,
          hospitalId,
          status: AuditStatus.SUCCESS,
          metadata: metadata as Prisma.InputJsonValue
        }
      });
      return row;
    });

    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      status: updated.status,
      departmentId: updated.departmentId,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      roles: updated.roles.map((grant) => grant.role),
      credentialStatus: updated.supabaseSub ? "SSO" : updated.passwordHash ? "SET" : "PENDING"
    };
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


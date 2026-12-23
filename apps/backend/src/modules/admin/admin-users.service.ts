/**
 * @file admin-users.service.ts
 * @path apps/backend/src/modules/admin/admin-users.service.ts
 * @description [F4] Manajemen akun internal oleh admin SSO: invite (tanpa password
 *   default), reset password + revoke sesi, aktivasi via token sekali pakai.
 *   Actor audit = User.id lokal (`@ActorId()`), BUKAN sub Supabase.
 *   Audit + mutasi bisnis ditulis dalam SATU transaksi (kontrak §8).
 * @see plan/sa_simrs_0020_f1_contract.md §6.1, §6.3, §8
 */

import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { PrismaService } from "../../shared/prisma/prisma.service";
import {
  accountTokenOnce,
  invalidateOpenAccountTokens,
  issueAccountToken,
  persistAccountToken
} from "../auth/account-token";
import { normalizeRoleKey } from "../auth/auth-role.util";
import {
  assertAuthTokenUsable,
  AUTH_TOKEN_KINDS,
  type AuthTokenKind
} from "../auth/internal-auth-token.util";
import { authError, internalAuthError } from "../auth/internal-auth.errors";
import { hashInternalPassword, validateInternalPasswordPolicy } from "../auth/internal-password.util";
import { hashOpaqueToken } from "../auth/internal-session-cookie.util";

import { InternalActivateDto } from "./dto/admin-activate.dto";
import { AdminInviteUserDto } from "./dto/admin-invite-user.dto";

type Actor = { actorId?: string | null; ip?: string; userAgent?: string };

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService
  ) {}

  private appUrl(): string {
    return this.config.get<string>("APP_URL", "https://simrs.nathara.ac.id");
  }

  /**
   * F4 invite: buat User internal dengan passwordHash = NULL + token aktivasi
   * 24 jam. Role reserved DITOLAK (account internal tidak boleh jadi ADMIN_SSO).
   * hospitalId kosong → hospital AKTIF pertama; admin SSO tidak dipaksa punya.
   */
  async invite(input: AdminInviteUserDto, actor: Actor = {}) {
    const email = (input.email ?? "").trim().toLowerCase();
    const name = (input.name ?? "").trim();
    const roleKeys = [...new Set((input.roleKeys ?? []).map((key) => key.trim()).filter(Boolean))];

    if (roleKeys.some((key) => RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(key)))) {
      throw authError.roleReserved();
    }
    if (!email || !name) throw authError.validationFailed("Email dan nama wajib diisi");

    const duplicate = await this.prisma.user.findUnique({ where: { email } });
    if (duplicate) throw internalAuthError(409, "validation-failed", "Email sudah terdaftar");

    let hospitalId: string;
    if (input.hospitalId?.trim()) {
      const hospital = await this.prisma.hospital.findUnique({ where: { id: input.hospitalId.trim() } });
      if (!hospital) throw authError.validationFailed("Rumah sakit tidak ditemukan");
      hospitalId = hospital.id;
    } else {
      const firstActive = await this.prisma.hospital.findFirst({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "asc" }
      });
      if (!firstActive) throw authError.validationFailed("Belum ada rumah sakit aktif");
      hospitalId = firstActive.id;
    }

    const roles = roleKeys.length
      ? await this.prisma.role.findMany({ where: { key: { in: roleKeys } }, select: { id: true, key: true } })
      : [];
    if (roles.length !== roleKeys.length) throw authError.validationFailed("Ada peran yang tidak dikenal");

    const now = new Date();
    const issued = issueAccountToken(this.appUrl(), "ACTIVATION", now);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name,
          status: "ACTIVE",
          hospitalId,
          passwordHash: null,
          roles: {
            create: roles.map((role) => ({
              roleId: role.id,
              assignedBy: actor.actorId ?? null
            }))
          }
        },
        select: { id: true, email: true, name: true, hospitalId: true }
      });
      await persistAccountToken(tx.userAuthToken, created.id, "ACTIVATION", issued, actor.actorId ?? null);
      await tx.auditLog.create({
        data: {
          action: AuditAction.USER_CREATE,
          module: AuditModule.USER_MANAGEMENT,
          entity: "User",
          entityId: created.id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          // TANPA email/PII: cukup id + daftar role + tenant.
          metadata: { roles: roles.map((r) => r.key), hospitalId } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
      return created;
    });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      hospitalId: user.hospitalId,
      roles: roles.map((role) => role.key).sort(),
      // Token/link mentah HANYA tampil di sini — sekali, TIDAK disimpan/log.
      activation: accountTokenOnce(issued)
    };
  }

  /** Inti reset: token lama (ACTIVATION/RESET) dicabut, sesi dicabut, token baru. */
  private async issuePasswordReset(
    id: string,
    actor: Actor,
    reason: "admin-reset" | "hospital-admin-reset"
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, supabaseSub: true }
    });
    if (!user) throw new NotFoundException("User not found");
    // Akun SSO tidak punya password lokal — tidak boleh di-reset lewat pintu ini.
    if (user.supabaseSub != null) throw authError.ssoAccount();

    const now = new Date();
    const issued = issueAccountToken(this.appUrl(), "RESET", now);
    const revokedSessions = await this.prisma.$transaction(async (tx) => {
      // [Batch 2 / C2] Regenerasi = token lama tak terpakai, termasuk token
      // aktivasi yang belum dipakai (akun dari POST /v1/users).
      const invalidated = await invalidateOpenAccountTokens(tx.userAuthToken, id, ["ACTIVATION", "RESET"], now);
      const sessions = await tx.userSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now }
      });
      await persistAccountToken(tx.userAuthToken, id, "RESET", issued, actor.actorId ?? null);
      await tx.auditLog.create({
        data: {
          action: AuditAction.RESET_PASSWORD,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: id,
          actorId: actor.actorId ?? null,
          status: AuditStatus.SUCCESS,
          metadata: {
            reason,
            revokedSessions: sessions.count,
            invalidatedTokens: invalidated
          } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
      return sessions.count;
    });

    return {
      userId: id,
      revokedSessions,
      reset: accountTokenOnce(issued)
    };
  }

  /** [F4] Reset oleh ADMIN_SSO lewat /admin/users/:id/reset-password. */
  async resetPassword(id: string, actor: Actor = {}) {
    return this.issuePasswordReset(id, actor, "admin-reset");
  }

  /**
   * [Batch 2 / C2-b; SA-SIMRS-0028 / sec F-2] Reset oleh HOSPITAL_ADMIN
   * untuk staf RS-nya sendiri. Pintu = InternalSessionGuard + izin
   * `users.write`; tenant SELALU dari sesi. Urutan cek: tenant 404 →
   * reserved 403 → PATIENT 404 → SSO 403. Blok EKSPLISIT semua role
   * reserved ["SYSTEM_ADMIN","ADMIN","HOSPITAL_ADMIN"] (F-2).
   * TIDAK membuka /admin untuk principal internal.
   */
  async resetPasswordForStaff(
    input: { userId?: string },
    actor: Actor & { hospitalId?: string | null; permissions?: string[] }
  ) {
    if (!actor.permissions?.includes("users.write")) throw authError.insufficientPermissions();
    if (!actor.hospitalId) throw authError.tenantMissing();

    const target = await this.prisma.user.findUnique({
      where: { id: (input.userId ?? "").trim() },
      select: {
        id: true,
        supabaseSub: true,
        hospitalId: true,
        roles: { select: { role: { select: { key: true } } } }
      }
    });
    if (!target || target.hospitalId !== actor.hospitalId) throw new NotFoundException("User not found");

    const targetRoles = target.roles.map((grant) => grant.role.key.toUpperCase());
    if (
      targetRoles.some((key) => ["SYSTEM_ADMIN", "ADMIN", "HOSPITAL_ADMIN"].includes(key))
    ) {
      throw authError.roleReserved();
    }
    if (targetRoles.includes("PATIENT")) throw new NotFoundException("User not found");
    if (target.supabaseSub != null) throw authError.ssoAccount();

    return this.issuePasswordReset(target.id, actor, "hospital-admin-reset");
  }

  /**
   * Publik: token ACTIVATION/RESET + newPassword → passwordHash, aktif, audit.
   * Claim token dilakukan dengan `updateMany({usedAt:null})` di dalam transaksi
   * → sekali pakai walau dua request bersamaan.
   */
  async activate(
    input: InternalActivateDto,
    actor: Actor = {},
    allowedKinds: readonly AuthTokenKind[] = AUTH_TOKEN_KINDS
  ) {
    const tokenHash = hashOpaqueToken((input.token ?? "").trim());
    const now = new Date();
    const row = await this.prisma.userAuthToken.findUnique({ where: { tokenHash } });
    assertAuthTokenUsable(row, allowedKinds, now);

    const user = await this.prisma.user.findUnique({
      where: { id: row.userId },
      select: { id: true, email: true, name: true, status: true, passwordHash: true, supabaseSub: true }
    });
    if (!user) throw authError.tokenInvalid();
    // Akun SSO tidak pernah mendapat password lokal.
    if (user.supabaseSub != null) throw authError.ssoAccount();

    const reason = await validateInternalPasswordPolicy(input.newPassword ?? "", {
      email: user.email,
      name: user.name,
      currentHash: user.passwordHash
    });
    if (reason) throw authError.passwordPolicyViolation(reason);

    const passwordHash = await hashInternalPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.userAuthToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now }
      });
      if (claimed.count !== 1) throw authError.tokenInvalid();
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          status: "ACTIVE",
          failedLoginAttempts: 0,
          lockedUntil: null
        }
      });
      // S6: setelah password ditetapkan, sesi lama (bila ada) tidak boleh tetap hidup.
      await tx.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now }
      });
      await tx.auditLog.create({
        data: {
          action: row.kind === "RESET" ? AuditAction.RESET_PASSWORD : AuditAction.CHANGE_PASSWORD,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: user.id,
          actorId: user.id,
          status: AuditStatus.SUCCESS,
          metadata: { reason: row.kind === "RESET" ? "admin-reset" : "activation", door: "internal" } as Prisma.InputJsonValue,
          ip: actor.ip,
          userAgent: actor.userAgent
        }
      });
    });

    return { userId: user.id, message: "Password berhasil ditetapkan — silakan masuk" };
  }
}

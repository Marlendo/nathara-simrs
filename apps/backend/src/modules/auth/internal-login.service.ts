/**
 * @file internal-login.service.ts
 * @path apps/backend/src/modules/auth/internal-login.service.ts
 * @description [F2 internal auth] Login internal, lockout terisolasi, rotasi,
 *   ganti password, dan manajemen sesi. Principal SSO TIDAK pernah disentuh:
 *   pencarian login hanya `supabaseSub: null` + `passwordHash != null`;
 *   `failedLoginAttempts`/`lockedUntil` hanya ditulis untuk akun internal.
 *   Audit + mutasi sesi ditulis dalam SATU transaksi (kontrak §8, L1 fix).
 * @see plan/sa_simrs_0020_f1_contract.md §3.1, §3.2, §3 S4-S6, §6.2, §8
 */

import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { PrismaService } from "../../shared/prisma/prisma.service";

import { assertLoginAudience, normalizeRoleKey } from "./auth-role.util";
import { authError } from "./internal-auth.errors";
import {
  hashInternalPassword,
  validateInternalPasswordPolicy,
  verifyInternalPassword
} from "./internal-password.util";
import { newOpaqueToken } from "./internal-session-cookie.util";
import { toDoorSession, type InternalDoorSession, InternalSessionService } from "./internal-session.service";

const DEFAULT_LOCKOUT_THRESHOLD = 5;
const DEFAULT_LOCKOUT_BASE_S = 15 * 60;
const DEFAULT_LOCKOUT_MAX_S = 24 * 60 * 60;

type LoginUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  passwordHash: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  supabaseSub: string | null;
};

type AuditInput = {
  action: AuditAction;
  entityId?: string;
  actorId?: string | null;
  status?: AuditStatus;
  description?: string;
  metadata?: Prisma.InputJsonValue;
};

export type IssuedInternalAuth = {
  token: string;
  csrfToken: string;
  session: InternalDoorSession;
};

@Injectable()
export class InternalLoginService {
  private readonly logger = new Logger(InternalLoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sessions: InternalSessionService
  ) {}

  private ttl(name: string, fallback: number): number {
    const raw = Number(this.config.get(name, fallback));
    return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
  }

  private lockoutThreshold(): number {
    return this.ttl("INTERNAL_LOCKOUT_THRESHOLD", DEFAULT_LOCKOUT_THRESHOLD);
  }

  private lockoutBaseS(): number {
    return this.ttl("INTERNAL_LOCKOUT_BASE_S", DEFAULT_LOCKOUT_BASE_S);
  }

  private lockoutMaxS(): number {
    return this.ttl("INTERNAL_LOCKOUT_MAX_S", DEFAULT_LOCKOUT_MAX_S);
  }

  /** 5 gagal → 15 mnt; lockout berulang → 30, 60, … mnt (cap 24 jam). */
  private lockoutSeconds(attempts: number): number {
    const threshold = this.lockoutThreshold();
    if (attempts < threshold) return 0;
    const step = Math.floor((attempts - threshold) / threshold);
    return Math.min(this.lockoutBaseS() * Math.pow(2, step), this.lockoutMaxS());
  }

  /** Audit non-kritis (mis. email tidak ditemukan). Gagal audit tidak menggagalkan auth. */
  private async audit(input: AuditInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: input.action,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: input.entityId,
          actorId: input.actorId ?? null,
          status: input.status ?? AuditStatus.SUCCESS,
          description: input.description,
          metadata: input.metadata
        }
      });
    } catch {
      // Label tetap — TANPA pesan Prisma/PII/password/token.
      this.logger.error(`audit-write-failed code=unknown action=${input.action} entity=User`);
    }
  }

  private normalizeEmail(value: string): string {
    return (value ?? "").trim().toLowerCase();
  }

  /** Cek eligible (status/role/audience/tenant) — TANPA menulis counter SSO. */
  private async assertEligible(user: LoginUser): Promise<void> {
    if (user.status !== "ACTIVE") {
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Login internal ditolak: akun nonaktif",
        metadata: { door: "internal", reason: "account-disabled" }
      });
      throw authError.accountDisabled();
    }
    const assignments = (await this.prisma.userRole.findMany({
      where: { userId: user.id },
      select: { role: { select: { key: true } } }
    })) as Array<{ role: { key: string } }>;
    const keys = assignments.map((a) => a.role.key);
    if (keys.some((key) => RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(key)))) {
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Login internal ditolak: rolereserved",
        metadata: { door: "internal", reason: "role-reserved" }
      });
      throw authError.roleReserved();
    }
    try {
      assertLoginAudience(keys, "staff");
    } catch {
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Login internal ditolak: audience",
        metadata: { door: "internal", reason: "insufficient-permissions" }
      });
      throw authError.insufficientPermissions();
    }
    if (!user.hospitalId) {
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Login internal ditolak: tenant kosong",
        metadata: { door: "internal", reason: "tenant-missing" }
      });
      throw authError.tenantMissing();
    }
  }

  /** Gagal kredensial: increment + (bila ambang tercapai) lockout + audit SATU transaksi. */
  private async recordFailure(user: LoginUser, now: Date): Promise<void> {
    const attempts = user.failedLoginAttempts + 1;
    const lockS = this.lockoutSeconds(attempts);
    const lockedUntil = lockS > 0 ? new Date(now.getTime() + lockS * 1000) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: attempts, ...(lockedUntil ? { lockedUntil } : {}) }
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.LOGIN_FAILED,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: user.id,
          actorId: user.id,
          status: AuditStatus.FAILED,
          description: "Login internal gagal",
          metadata: { door: "internal", reason: "invalid-credentials", lockoutSeconds: lockS || null }
        }
      });
    });
  }

  /**
   * Login publik pintu internal. Respons generik untuk email tidak ada ATAU
   * password salah (anti-enumerasi). Akun SSO TIDAK bisa lewat pintu ini.
   */
  async login(input: {
    email: string;
    password: string;
    ip?: string;
    userAgent?: string;
    deviceInfo?: string;
    now?: Date;
  }): Promise<IssuedInternalAuth> {
    const now = input.now ?? new Date();
    const email = this.normalizeEmail(input.email);

    // Isolasi: hanya akun internal (tanpa supabaseSub, punya passwordHash).
    const user = (await this.prisma.user.findFirst({
      where: { email, supabaseSub: null, passwordHash: { not: null } }
    })) as LoginUser | null;
    if (!user || !user.passwordHash) {
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        status: AuditStatus.FAILED,
        description: "Login internal gagal",
        metadata: { door: "internal", reason: "invalid-credentials" }
      });
      throw authError.invalidCredentials();
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      const retry = (user.lockedUntil.getTime() - now.getTime()) / 1000;
      await this.audit({
        action: AuditAction.LOGIN_FAILED,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Login internal ditolak: akun terkunci",
        metadata: { door: "internal", reason: "account-locked", lockoutSeconds: Math.ceil(retry) }
      });
      throw authError.accountLocked(retry);
    }

    const ok = await verifyInternalPassword(input.password ?? "", user.passwordHash);
    if (!ok) {
      await this.recordFailure(user, now);
      throw authError.invalidCredentials();
    }

    await this.assertEligible(user);

    const token = this.sessions.newToken();
    const csrfToken = newOpaqueToken();
    const session = await this.prisma.$transaction(async (tx) => {
      // S5: login ke-4 mencabut sesi tertua.
      const active = await tx.userSession.findMany({
        where: { userId: user.id, revokedAt: null },
        orderBy: { createdAt: "asc" },
        select: { id: true }
      });
      const excess = Math.max(0, active.length - (this.sessions.maxSessions() - 1));
      if (excess > 0) {
        await tx.userSession.updateMany({
          where: { id: { in: active.slice(0, excess).map((row) => row.id) } },
          data: { revokedAt: now }
        });
      }
      const row = await tx.userSession.create({
        data: {
          userId: user.id,
          refreshToken: this.sessions.hash(token),
          expiresAt: new Date(now.getTime() + this.sessions.idleTtlS() * 1000),
          absoluteExpiresAt: new Date(now.getTime() + this.sessions.absoluteTtlS() * 1000),
          lastUsedAt: now,
          deviceInfo: input.deviceInfo ?? null,
          ipAddress: input.ip ?? null,
          userAgent: input.userAgent ?? null
        }
      });
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now }
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.LOGIN,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: user.id,
          actorId: user.id,
          status: AuditStatus.SUCCESS,
          description: "Login internal",
          metadata: { door: "internal", sessionId: row.id }
        }
      });
      return toDoorSession(row);
    });
    return { token, csrfToken, session };
  }

  /** Rotasi token (S4) — absolut TIDAK diperpanjang; CSRF ikut dirotasi. */
  async refresh(session: InternalDoorSession, now: Date = new Date()): Promise<IssuedInternalAuth> {
    const rotated = await this.sessions.rotate(session, now);
    return { token: rotated.token, csrfToken: newOpaqueToken(), session: rotated.session };
  }

  /** Ganti password: revoke SEMUA sesi lama + terbitkan satu sesi baru (S4/S6). */
  async changePassword(input: {
    userId: string;
    session: InternalDoorSession;
    currentPassword: string;
    newPassword: string;
    now?: Date;
  }): Promise<IssuedInternalAuth> {
    const now = input.now ?? new Date();
    const user = (await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true, email: true, name: true, passwordHash: true, supabaseSub: true }
    })) as LoginUser | null;
    if (!user || !user.passwordHash || user.supabaseSub != null) {
      await this.audit({
        action: AuditAction.CHANGE_PASSWORD,
        entityId: input.userId,
        actorId: input.userId,
        status: AuditStatus.FAILED,
        description: "Ganti password ditolak",
        metadata: { door: "internal", reason: "invalid-current-password" }
      });
      throw authError.invalidCurrentPassword();
    }
    if (!(await verifyInternalPassword(input.currentPassword ?? "", user.passwordHash))) {
      await this.audit({
        action: AuditAction.CHANGE_PASSWORD,
        entityId: user.id,
        actorId: user.id,
        status: AuditStatus.FAILED,
        description: "Ganti password ditolak",
        metadata: { door: "internal", reason: "invalid-current-password" }
      });
      throw authError.invalidCurrentPassword();
    }
    const reason = await validateInternalPasswordPolicy(input.newPassword ?? "", {
      email: user.email,
      name: user.name,
      currentHash: user.passwordHash
    });
    if (reason) throw authError.passwordPolicyViolation(reason);

    const nextHash = await hashInternalPassword(input.newPassword);
    const token = this.sessions.newToken();
    const csrfToken = newOpaqueToken();
    const absoluteExpiresAt = input.session.absoluteExpiresAt;
    if (!absoluteExpiresAt) throw authError.sessionExpired();

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: nextHash, failedLoginAttempts: 0, lockedUntil: null }
      });
      await tx.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now }
      });
      const row = await tx.userSession.create({
        data: {
          userId: user.id,
          refreshToken: this.sessions.hash(token),
          expiresAt: new Date(now.getTime() + this.sessions.idleTtlS() * 1000),
          absoluteExpiresAt,
          lastUsedAt: now
        }
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.CHANGE_PASSWORD,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: user.id,
          actorId: user.id,
          status: AuditStatus.SUCCESS,
          description: "Ganti password internal",
          metadata: { door: "internal", sessionId: row.id, revokedSessions: true }
        }
      });
      return toDoorSession(row);
    });
    return { token, csrfToken, session };
  }

  /** GET /sessions — ringkasan sesi aktif TANPA token/hash. */
  async listSessions(userId: string, currentSessionId: string, now: Date = new Date()) {
    const rows = await this.sessions.listActiveForUser(userId, now);
    return rows.map((row) => ({
      id: row.id,
      deviceInfo: row.deviceInfo ?? null,
      ipAddress: row.ipAddress ?? null,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      absoluteExpiresAt: row.absoluteExpiresAt?.toISOString() ?? null,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      isCurrent: row.id === currentSessionId
    }));
  }

  /** DELETE /sessions dengan sessionId — revoke satu sesi milik sendiri + audit. */
  async revokeSession(userId: string, sessionId: string, currentSessionId: string): Promise<number> {
    if (sessionId === currentSessionId) {
      throw authError.validationFailed("Gunakan logout untuk mencabut sesi saat ini");
    }
    const row = await this.prisma.userSession.findUnique({ where: { id: sessionId } });
    if (!row || row.userId !== userId || row.revokedAt) {
      throw authError.validationFailed("Sesi tidak ditemukan");
    }
    return this.sessions.revokeWithAudit({
      sessionId,
      audit: {
        action: AuditAction.SESSION_REVOKE,
        entity: "User",
        entityId: userId,
        actorId: userId,
        status: AuditStatus.SUCCESS,
        description: "Cabut sesi internal",
        metadata: { door: "internal", reason: "user-revoke", sessionId, count: 1 }
      }
    });
  }

  /** DELETE /sessions tanpa sessionId — revoke semua sesi lain (current tetap). */
  async revokeOthers(userId: string, currentSessionId: string, now: Date = new Date()): Promise<number> {
    const active = await this.sessions.listActiveForUser(userId, now);
    const ids = active.filter((row) => row.id !== currentSessionId).map((row) => row.id);
    if (ids.length === 0) return 0;
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.userSession.updateMany({
        where: { id: { in: ids }, revokedAt: null },
        data: { revokedAt: now }
      });
      if (result.count > 0) {
        await tx.auditLog.create({
          data: {
            action: AuditAction.SESSION_REVOKE,
            module: AuditModule.AUTH,
            entity: "User",
            entityId: userId,
            actorId: userId,
            status: AuditStatus.SUCCESS,
            description: "Cabut semua sesi internal lain",
            metadata: { door: "internal", reason: "user-revoke-others", count: result.count }
          }
        });
      }
      return result.count;
    });
  }
}

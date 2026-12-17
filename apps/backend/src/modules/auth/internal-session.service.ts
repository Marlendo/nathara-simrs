/**
 * @file internal-session.service.ts
 * @path apps/backend/src/modules/auth/internal-session.service.ts
 * @description [F1 internal auth] Sesi pintu internal + RBAC loader per-request.
 *   Token opaque 32B → SHA-256 hex di UserSession.refreshToken; idle sliding
 *   (throttle tulis), batas absolut TIDAK sliding; revoke/rotasi; default deny.
 *   Principal DIHITUNG per request (I9), TIDAK di-cache lintas request.
 * @see plan/sa_simrs_0020_f1_contract.md §3, §5
 */

import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditAction, AuditModule, AuditStatus, Prisma, type UserSession } from "@prisma/client";

import type { InternalRequestUser } from "../../common/auth/principal";
import { RESERVED_INTERNAL_ROLE_KEYS } from "../../common/auth/principal";
import { PrismaService } from "../../shared/prisma/prisma.service";

import { assertLoginAudience, normalizeRoleKey, type LoginAudience } from "./auth-role.util";
import { authError } from "./internal-auth.errors";
import { hashOpaqueToken, newOpaqueToken } from "./internal-session-cookie.util";

const DEFAULT_IDLE_TTL_S = 1800; // 30 menit
const DEFAULT_ABSOLUTE_TTL_S = 28800; // 8 jam
const DEFAULT_TOUCH_THROTTLE_S = 60;

export type InternalDoorSession = Pick<
  UserSession,
  "id" | "userId" | "refreshToken" | "expiresAt" | "absoluteExpiresAt" | "lastUsedAt" | "revokedAt"
>;

export function toDoorSession(row: UserSession): InternalDoorSession {
  return {
    id: row.id,
    userId: row.userId,
    refreshToken: row.refreshToken,
    expiresAt: row.expiresAt,
    absoluteExpiresAt: row.absoluteExpiresAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt
  };
}

type RoleAssignment = {
  role: { key: string; permissions: Array<{ permission: { key: string } }> };
};

@Injectable()
export class InternalSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService
  ) {}

  private ttl(name: string, fallback: number): number {
    const raw = Number(this.config.get(name, fallback));
    return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
  }

  idleTtlS(): number {
    return this.ttl("INTERNAL_SESSION_IDLE_TTL_S", DEFAULT_IDLE_TTL_S);
  }

  absoluteTtlS(): number {
    return this.ttl("INTERNAL_SESSION_ABSOLUTE_TTL_S", DEFAULT_ABSOLUTE_TTL_S);
  }

  touchThrottleS(): number {
    return this.ttl("INTERNAL_SESSION_TOUCH_THROTTLE_S", DEFAULT_TOUCH_THROTTLE_S);
  }

  newToken(): string {
    return newOpaqueToken();
  }

  hash(token: string): string {
    return hashOpaqueToken(token);
  }

  /**
   * S1/S2: buat sesi. `token` mentah dikembalikan ke caller (cookie), DB hanya hash.
   * Dipakai fixture test F1; login publik (F2) akan memakai jalur yang sama.
   */
  async create(input: {
    userId: string;
    token?: string;
    now?: Date;
    deviceInfo?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ token: string; session: InternalDoorSession }> {
    const token = input.token ?? this.newToken();
    const now = input.now ?? new Date();
    const row = await this.prisma.userSession.create({
      data: {
        userId: input.userId,
        refreshToken: this.hash(token),
        expiresAt: new Date(now.getTime() + this.idleTtlS() * 1000),
        absoluteExpiresAt: new Date(now.getTime() + this.absoluteTtlS() * 1000),
        lastUsedAt: now,
        deviceInfo: input.deviceInfo ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null
      }
    });
    return { token, session: toDoorSession(row) };
  }

  async findByToken(token: string): Promise<InternalDoorSession | null> {
    const row = await this.prisma.userSession.findUnique({
      where: { refreshToken: this.hash(token) }
    });
    return row ? toDoorSession(row) : null;
  }

  async findById(id: string): Promise<InternalDoorSession | null> {
    const row = await this.prisma.userSession.findUnique({ where: { id } });
    return row ? toDoorSession(row) : null;
  }

  /** S2: fail-closed bila revoked / idle lewat / absolut null atau lewat. */
  assertUsable(session: InternalDoorSession, now: Date = new Date()): void {
    if (session.revokedAt) throw authError.sessionRevoked();
    if (!session.absoluteExpiresAt || session.absoluteExpiresAt.getTime() <= now.getTime()) {
      throw authError.sessionExpired();
    }
    if (session.expiresAt.getTime() <= now.getTime()) throw authError.sessionExpired();
  }

  /**
   * S3: sliding dengan throttle tulis. `absoluteExpiresAt` TIDAK pernah diperpanjang.
   * Mengembalikan session lama (objek sama) bila masih dalam jendela throttle.
   */
  async touch(session: InternalDoorSession, now: Date = new Date()): Promise<InternalDoorSession> {
    const last = session.lastUsedAt?.getTime();
    if (last !== undefined && now.getTime() - last < this.touchThrottleS() * 1000) return session;
    if (!session.absoluteExpiresAt) return session; // fail-closed di assertUsable
    const idleEnd = now.getTime() + this.idleTtlS() * 1000;
    const nextIdle = new Date(Math.min(idleEnd, session.absoluteExpiresAt.getTime()));
    const row = await this.prisma.userSession.update({
      where: { id: session.id },
      data: { expiresAt: nextIdle, lastUsedAt: now }
    });
    return toDoorSession(row);
  }

  /** S4/S6: revoke satu sesi (idempoten). */
  async revoke(sessionId: string, now: Date = new Date()): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now }
    });
  }

  /** S6: revoke semua sesi user — dipakai F2/F4/F6 (transaksi audit di caller). */
  async revokeAllForUser(userId: string, now: Date = new Date()): Promise<number> {
    const result = await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now }
    });
    return result.count;
  }

  /** S5: batas sesi aktif per user (dari env, default 3). */
  maxSessions(): number {
    return this.ttl("MAX_CONCURRENT_SESSIONS", 3);
  }

  /** S2/S5: baris sesi aktif user untuk list/revoke & trim oldest (tanpa token mentah). */
  async listActiveForUser(userId: string, now: Date = new Date()): Promise<UserSession[]> {
    return this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
        OR: [{ absoluteExpiresAt: null }, { absoluteExpiresAt: { gt: now } }]
      },
      orderBy: { createdAt: "asc" }
    });
  }

  /**
   * [F2 / L1] SATU transaksi: revoke sesi + tulis AuditLog. Tidak ada aksi
   * bisnis setengah jadi (kontrak §8). Dipanggil logout/change-password/revoke.
   * Cookie clearing tetap dilakukan caller di kedua cabang (gagal/berhasil).
   */
  async revokeWithAudit(input: {
    sessionId: string;
    audit: {
      action: AuditAction;
      module?: AuditModule;
      entity: string;
      entityId?: string;
      actorId?: string | null;
      status?: AuditStatus;
      description?: string;
      metadata?: Prisma.InputJsonValue;
      ip?: string;
      userAgent?: string;
    };
    now?: Date;
  }): Promise<number> {
    const now = input.now ?? new Date();
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.userSession.updateMany({
        where: { id: input.sessionId, revokedAt: null },
        data: { revokedAt: now }
      });
      if (result.count > 0) {
        const a = input.audit;
        await tx.auditLog.create({
          data: {
            action: a.action,
            module: a.module ?? AuditModule.AUTH,
            entity: a.entity,
            entityId: a.entityId,
            actorId: a.actorId ?? null,
            status: a.status ?? AuditStatus.SUCCESS,
            description: a.description,
            metadata: a.metadata,
            ip: a.ip,
            userAgent: a.userAgent
          }
        });
      }
      return result.count;
    });
  }

  /**
   * S4: rotasi token. Token lama di-revoke; batas absolut DIPERTAHANKAN (tidak
   * diperpanjang). Dipakai F2 `/refresh`; reuse token lama → 401 session-revoked.
   */
  async rotate(session: InternalDoorSession, now: Date = new Date()): Promise<{ token: string; session: InternalDoorSession }> {
    const token = this.newToken();
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.userSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now }
      });
      const row = await tx.userSession.create({
        data: {
          userId: session.userId,
          refreshToken: this.hash(token),
          expiresAt: new Date(now.getTime() + this.idleTtlS() * 1000),
          absoluteExpiresAt: session.absoluteExpiresAt,
          lastUsedAt: now
        }
      });
      return toDoorSession(row);
    });
    return { token, session: created };
  }

  /**
   * §5 loader: User → status/lock/SSO → reserved role → UserRole/Role/Permission
   * → audience → tenant. Selalu DB per request (I9). TIDAK mengisi ["*"] / ADMIN_SSO.
   */
  async loadPrincipal(
    session: InternalDoorSession,
    audience: LoginAudience,
    now: Date = new Date()
  ): Promise<InternalRequestUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        hospitalId: true,
        departmentId: true,
        supabaseSub: true,
        lockedUntil: true
      }
    });
    if (!user) throw authError.unauthenticated();
    if (user.status !== "ACTIVE") throw authError.accountDisabled();
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      throw authError.accountLocked((user.lockedUntil.getTime() - now.getTime()) / 1000);
    }
    // I6: akun SSO ditolak pintu internal, walau punya passwordHash.
    if (user.supabaseSub != null) throw authError.ssoAccount();

    const assignments = (await this.prisma.userRole.findMany({
      where: { userId: user.id },
      select: {
        role: {
          select: { key: true, permissions: { select: { permission: { select: { key: true } } } } }
        }
      }
    })) as RoleAssignment[];

    const rawRoles = assignments.map((a) => a.role.key);
    // §5 step 3 + AT-04: SYSTEM_ADMIN dan alias legacy "admin" = reserved.
    if (rawRoles.some((key) => RESERVED_INTERNAL_ROLE_KEYS.has(normalizeRoleKey(key)))) {
      throw authError.roleReserved();
    }

    const roles = [...new Set(rawRoles)].sort();
    const permissionSet = new Set<string>();
    for (const assignment of assignments) {
      for (const grant of assignment.role.permissions) permissionSet.add(grant.permission.key);
    }
    const permissions = [...permissionSet].sort();

    // §5 step 6: audience — staff door menolak akun tanpa role staff.
    try {
      assertLoginAudience(roles, audience);
    } catch {
      throw authError.insufficientPermissions();
    }

    // §5 step 7 / I8: tenant selalu dari DB.
    let hospitalId = user.hospitalId;
    if (audience === "staff") {
      if (!hospitalId) throw authError.tenantMissing();
    } else {
      const patient = await this.prisma.patient.findUnique({
        where: { userId: user.id },
        select: { hospitalId: true }
      });
      hospitalId = patient?.hospitalId ?? null;
    }

    // I2/R6: TIDAK ada field `sso`, `role`, `scope`; TIDAK ada permissions ["*"].
    return {
      kind: audience === "patient" ? "INTERNAL_PATIENT" : "INTERNAL_STAFF",
      userId: user.id,
      localUserId: user.id,
      email: user.email,
      name: user.name,
      status: user.status,
      hospitalId,
      departmentId: user.departmentId,
      roles,
      permissions,
      sessionId: session.id
    };
  }
}

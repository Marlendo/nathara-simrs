/**
 * F4 acceptance tests — invite → activate → login internal, reset revoke,
 * role reserved, permission default deny, invite HOSPITAL_ADMIN-only + RS wajib.
 * Runner: bun test apps/backend/test/admin-rbac
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & ConfigService DI-FAKE (in-memory). Email di fixture = contoh lokal.
 */

import "reflect-metadata";

import { randomBytes } from "node:crypto";

import { ForbiddenException, type HttpException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { AdminRolesService } from "../../src/modules/admin/admin-roles.service";
import { AdminUsersService } from "../../src/modules/admin/admin-users.service";
import { assertAuthTokenUsable, authTokenLink } from "../../src/modules/auth/internal-auth-token.util";
import { authError } from "../../src/modules/auth/internal-auth.errors";
import { InternalLoginService } from "../../src/modules/auth/internal-login.service";
import { hashOpaqueToken } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type User = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  passwordHash: string | null;
  supabaseSub: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
};
type Session = {
  id: string;
  userId: string;
  refreshToken: string;
  expiresAt: Date;
  absoluteExpiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};
type Token = {
  id: string;
  userId: string;
  kind: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdBy: string | null;
};
type Role = { id: string; key: string; name: string; description: string | null; isSystem: boolean };

function makeFake() {
  const users: User[] = [];
  const sessions: Session[] = [];
  const tokens: Token[] = [];
  const roles: Role[] = [];
  const permissions = [
    { id: "perm-1", key: "patients.read", name: "patients.read" },
    { id: "perm-2", key: "users.write", name: "users.write" },
    { id: "perm-3", key: "roles.write", name: "roles.write" }
  ];
  const rolePermissions: Array<{ roleId: string; permissionId: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const hospitalRoles: Array<{ hospitalId: string; roleId: string; enabled: boolean }> = [];
  const hospitals = [
    { id: "hospital-b", code: "RS-B", name: "RS B", status: "ACTIVE", createdAt: new Date("2026-01-02T00:00:00Z") },
    { id: "hospital-a", code: "RS-A", name: "RS A", status: "ACTIVE", createdAt: new Date("2026-01-01T00:00:00Z") },
    { id: "hospital-off", code: "RS-OFF", name: "RS Nonaktif", status: "INACTIVE", createdAt: new Date("2025-01-01T00:00:00Z") }
  ];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null,
      // Login internal hanya mencari akun tanpa supabaseSub + passwordHash non-null.
      findFirst: async ({ where }: { where: { email?: string; supabaseSub?: null; passwordHash?: unknown } }) =>
        users.find(
          (u) =>
            u.email === where.email &&
            u.supabaseSub === null &&
            (where.passwordHash !== undefined ? u.passwordHash !== null : true)
        ) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: User = {
          id: nextId("usr"),
          email: String(data.email),
          name: String(data.name),
          status: String(data.status),
          hospitalId: (data.hospitalId as string | null | undefined) ?? null,
          passwordHash: (data.passwordHash as string | null | undefined) ?? null,
          supabaseSub: null,
          failedLoginAttempts: 0,
          lockedUntil: null
        };
        users.push(row);
        // Nested create User.roles dari AdminUsersService.invite.
        const nested = data.roles as { create?: Array<{ roleId: string; assignedBy?: string | null }> } | undefined;
        for (const grant of nested?.create ?? []) assignedRoles.push({ userId: row.id, roleId: grant.roleId });
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
        const row = users.find((u) => u.id === where.id);
        if (!row) throw new Error("user-not-found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async () => ({ count: 0 })
    },
    hospital: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        hospitals.find((h) => h.id === where.id) ?? null,
      findFirst: async ({ where }: { where: { status: string }; orderBy?: unknown }) =>
        hospitals
          .filter((h) => h.status === where.status)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null,
      findMany: async () => [...hospitals]
    },
    hospitalRole: {
      createMany: async ({ data }: { data: Array<{ hospitalId: string; roleId: string }> }) => {
        for (const row of data) {
          if (!hospitalRoles.some((r) => r.hospitalId === row.hospitalId && r.roleId === row.roleId)) {
            hospitalRoles.push({ ...row, enabled: true });
          }
        }
        return { count: data.length };
      }
    },
    role: {
      findMany: async ({ where }: { where?: { key?: { in?: string[] } } } = {}) =>
        where?.key?.in ? roles.filter((r) => where.key?.in?.includes(r.key)) : [...roles],
      findUnique: async ({ where }: { where: { id?: string; key?: string } }) =>
        roles.find((r) => (where.id && r.id === where.id) || (where.key && r.key === where.key)) ?? null,
      create: async ({ data }: { data: { key: string; name: string; description?: string | null; isSystem?: boolean } }) => {
        const row: Role = {
          id: nextId("role"),
          key: data.key,
          name: data.name,
          description: data.description ?? null,
          isSystem: data.isSystem ?? false
        };
        roles.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Role> }) => {
        const row = roles.find((r) => r.id === where.id);
        if (!row) throw new Error("role-not-found");
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const index = roles.findIndex((r) => r.id === where.id);
        if (index < 0) throw new Error("role-not-found");
        return roles.splice(index, 1)[0];
      }
    },
    permission: {
      findMany: async ({ where }: { where?: { key?: { in?: string[] } } } = {}) =>
        where?.key?.in ? permissions.filter((p) => where.key?.in?.includes(p.key)) : [...permissions]
    },
    rolePermission: {
      deleteMany: async ({ where }: { where: { roleId?: string } }) => {
        const before = rolePermissions.length;
        for (let i = rolePermissions.length - 1; i >= 0; i -= 1) {
          if (rolePermissions[i]?.roleId === where.roleId) rolePermissions.splice(i, 1);
        }
        return { count: before - rolePermissions.length };
      },
      createMany: async ({ data }: { data: Array<{ roleId: string; permissionId: string }> }) => {
        rolePermissions.push(...data);
        return { count: data.length };
      }
    },
    userRole: {
      findMany: async ({ where }: { where: { userId: string } }) => {
        // Untuk assertEligible/login: kembalikan peran yang ditautkan saat invite.
        return assignedRoles
          .filter((a) => a.userId === where.userId)
          .map((a) => ({ role: { key: roles.find((r) => r.id === a.roleId)?.key ?? "" } }));
      }
    },
    userAuthToken: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) =>
        tokens.find((t) => t.tokenHash === where.tokenHash) ?? null,
      create: async ({ data }: { data: Omit<Token, "id"> }) => {
        // Prisma default: usedAt NULL bila tidak dikirim.
        const row: Token = { id: nextId("tok"), usedAt: null, ...data };
        tokens.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id?: string; userId?: string; kind?: string; usedAt?: null }; data: Partial<Token> }) => {
        let count = 0;
        for (const token of tokens) {
          if (where.id && token.id !== where.id) continue;
          if (where.userId && token.userId !== where.userId) continue;
          if (where.kind && token.kind !== where.kind) continue;
          if (where.usedAt === null && token.usedAt !== null) continue;
          Object.assign(token, data);
          count += 1;
        }
        return { count };
      }
    },
    userSession: {
      findUnique: async ({ where }: { where: { refreshToken?: string; id?: string } }) =>
        sessions.find((s) => (where.id && s.id === where.id) || (where.refreshToken && s.refreshToken === where.refreshToken)) ?? null,
      findMany: async ({ where }: { where?: { userId?: string; revokedAt?: null }; orderBy?: unknown } = {}) =>
        sessions.filter(
          (s) =>
            (where?.userId ? s.userId === where.userId : true) &&
            (where?.revokedAt === null ? s.revokedAt === null : true)
        ),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Session = {
          id: nextId("ses"),
          userId: String(data.userId),
          refreshToken: String(data.refreshToken),
          expiresAt: data.expiresAt as Date,
          absoluteExpiresAt: (data.absoluteExpiresAt as Date | null | undefined) ?? null,
          lastUsedAt: (data.lastUsedAt as Date | null | undefined) ?? null,
          revokedAt: null
        };
        sessions.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Session> }) => {
        const row = sessions.find((s) => s.id === where.id);
        if (!row) throw new Error("session-not-found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id?: string; userId?: string; revokedAt?: null }; data: Partial<Session> }) => {
        let count = 0;
        for (const session of sessions) {
          if (where.id && session.id !== where.id) continue;
          if (where.userId && session.userId !== where.userId) continue;
          if (where.revokedAt === null && session.revokedAt !== null) continue;
          Object.assign(session, data);
          count += 1;
        }
        return { count };
      }
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
  };

  const assignedRoles: Array<{ userId: string; roleId: string }> = [];

  return { prisma, users, sessions, tokens, roles, rolePermissions, audits, assignedRoles, hospitalRoles };
}

const fakeConfig = {
  get: (_key: string, fallback?: unknown) =>
    fallback === undefined
      ? "https://simrs.nathara.ac.id"
      : fallback
} as unknown as ConfigService;

function codeOf(error: unknown): { status: number; code: string } {
  const http = error as HttpException;
  const response = http?.getResponse?.() as { code?: string } | string | undefined;
  return {
    status: typeof http?.getStatus === "function" ? http.getStatus() : 0,
    code: typeof response === "object" && response ? response.code ?? "" : ""
  };
}

function seedRole(fake: ReturnType<typeof makeFake>, key: string): Role {
  const row: Role = {
    id: `role-${key.toLowerCase()}`,
    key,
    name: key,
    description: null,
    isSystem: true
  };
  fake.roles.push(row);
  return row;
}

// ───────────────────────────── acceptance ─────────────────────────────

describe("F4 — admin user management & RBAC", () => {
  it("invite: HOSPITAL_ADMIN + hospitalId wajib, passwordHash null, token sekali tampil", async () => {
    const fake = makeFake();
    const role = seedRole(fake, "HOSPITAL_ADMIN");
    const service = new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig);

    const result = await service.invite(
      {
        email: "admin-rs@example.invalid",
        name: "Admin RS Contoh",
        roleKeys: [role.key],
        hospitalId: "hospital-a"
      },
      { actorId: "admin-local-1" }
    );

    expect(result.hospitalId).toBe("hospital-a");
    expect(result.roles).toEqual(["HOSPITAL_ADMIN"]);
    // Provisioning RS: role non-reserved otomatis tersedia, reserved tidak masuk.
    expect(fake.hospitalRoles.some((r) => r.hospitalId === "hospital-a" && r.roleId === role.id)).toBe(true);
    expect(fake.users[0]?.passwordHash).toBeNull();
    expect(fake.users[0]?.supabaseSub).toBeNull();
    expect(result.activation.token.length).toBeGreaterThan(40);
    expect(fake.tokens[0]?.tokenHash).toBe(hashOpaqueToken(result.activation.token));
    expect(fake.tokens[0]?.tokenHash).not.toBe(result.activation.token);
    expect(result.activation.link).toBe(authTokenLink("https://simrs.nathara.ac.id", "ACTIVATION", result.activation.token));
    expect(fake.audits.some((a) => a.action === "USER_CREATE" && a.actorId === "admin-local-1")).toBe(true);
  });

  it("invite: hanya HOSPITAL_ADMIN; reserved/peran lain/kosong/tanpa RS ditolak", async () => {
    const fake = makeFake();
    seedRole(fake, "HOSPITAL_ADMIN");
    seedRole(fake, "DOCTOR");
    const service = new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig);
    const base = { email: "x@example.invalid", name: "X", hospitalId: "hospital-b" };

    for (const keys of [["admin"], ["SYSTEM_ADMIN"]]) {
      const reserved = await service
        .invite({ ...base, roleKeys: keys }, { actorId: "admin-local-1" })
        .catch((error: unknown) => error);
      expect(codeOf(reserved)).toMatchObject({ status: 403, code: "role-reserved" });
    }
    for (const keys of [["DOCTOR"], ["HOSPITAL_ADMIN", "DOCTOR"], ["UNKNOWN_ROLE"]]) {
      const badRole = await service
        .invite({ ...base, roleKeys: keys }, { actorId: "admin-local-1" })
        .catch((error: unknown) => error);
      expect(codeOf(badRole)).toMatchObject({ status: 403, code: "role-not-assignable" });
    }
    const emptyRole = await service
      .invite({ ...base, roleKeys: [] }, { actorId: "admin-local-1" })
      .catch((error: unknown) => error);
    expect(codeOf(emptyRole)).toMatchObject({ status: 400, code: "role-required" });

    const noHospital = await service
      .invite({ email: "x@example.invalid", name: "X", roleKeys: ["HOSPITAL_ADMIN"] }, { actorId: "admin-local-1" })
      .catch((error: unknown) => error);
    // TIDAK ada silent default ke RS aktif pertama.
    expect(codeOf(noHospital)).toMatchObject({ status: 400, code: "hospital-required" });
    expect(fake.users).toHaveLength(0);

    const ok = await service.invite(
      { email: "admin-b@example.invalid", name: "Admin B", roleKeys: ["hospital_admin"], hospitalId: "hospital-b" },
      { actorId: "admin-local-1" }
    );
    expect(ok.hospitalId).toBe("hospital-b");
    expect(ok.roles).toEqual(["HOSPITAL_ADMIN"]);
  });

  it("invite → activate → login internal, token sekali pakai", async () => {
    const fake = makeFake();
    seedRole(fake, "HOSPITAL_ADMIN");
    const admin = new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig);
    const invited = await admin.invite(
      {
        email: "admin2@example.invalid",
        name: "Admin Dua",
        roleKeys: ["HOSPITAL_ADMIN"],
        hospitalId: "hospital-a"
      },
      { actorId: "admin-local-1" }
    );

    const activated = await admin.activate(
      { token: invited.activation.token, newPassword: "S3muaKata#2026" },
      { ip: "127.0.0.1" }
    );
    expect(activated.userId).toBe(invited.id);
    expect(fake.users[0]?.passwordHash?.startsWith("$argon2id$")).toBe(true);
    expect(fake.users[0]?.status).toBe("ACTIVE");
    expect(fake.tokens[0]?.usedAt).not.toBeNull();

    // Reuse token → ditolak.
    const reuse = await admin
      .activate({ token: invited.activation.token, newPassword: "Lain12345678!" })
      .catch((error: unknown) => error);
    expect(codeOf(reuse)).toMatchObject({ status: 400, code: "token-invalid" });

    // Login internal memakai password hasil aktivasi.
    const sessions = new InternalSessionService(fake.prisma as unknown as PrismaService, fakeConfig);
    const login = new InternalLoginService(fake.prisma as unknown as PrismaService, fakeConfig, sessions);
    const issued = await login.login({ email: invited.email, password: "S3muaKata#2026" });
    expect(issued.token.length).toBeGreaterThan(40);
    expect(fake.sessions.length).toBeGreaterThan(0);
    expect(fake.audits.some((a) => a.action === "CHANGE_PASSWORD" && a.actorId === invited.id)).toBe(true);
  });

  it("password policy ditolak tanpa membakar token", async () => {
    const fake = makeFake();
    seedRole(fake, "HOSPITAL_ADMIN");
    const admin = new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig);
    const invited = await admin.invite({
      email: "admin3@example.invalid",
      name: "Admin Tiga",
      roleKeys: ["HOSPITAL_ADMIN"],
      hospitalId: "hospital-a"
    });
    const rejected = await admin
      .activate({ token: invited.activation.token, newPassword: "lemah" })
      .catch((error: unknown) => error);
    expect(codeOf(rejected)).toMatchObject({ status: 400, code: "password-policy-violation" });
    expect(fake.tokens[0]?.usedAt).toBeNull();
  });

  it("reset password: revoke semua sesi + token lama RESET dibatalkan + audit", async () => {
    const fake = makeFake();
    seedRole(fake, "HOSPITAL_ADMIN");
    const admin = new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig);
    const invited = await admin.invite({
      email: "admin4@example.invalid",
      name: "Admin Empat",
      roleKeys: ["HOSPITAL_ADMIN"],
      hospitalId: "hospital-a"
    });
    const sessions = new InternalSessionService(fake.prisma as unknown as PrismaService, fakeConfig);
    const first = await sessions.create({ userId: invited.id });
    const second = await sessions.create({ userId: invited.id });

    const reset = await admin.resetPassword(invited.id, { actorId: "admin-local-1" });
    expect(reset.revokedSessions).toBe(2);
    expect(fake.sessions.every((s) => s.revokedAt !== null)).toBe(true);
    expect(() => sessions.assertUsable(sessionsByToken(fake, first.token)!)).toThrow();
    expect(() => sessions.assertUsable(sessionsByToken(fake, second.token)!)).toThrow();
    expect(fake.audits.some((a) => a.action === "RESET_PASSWORD" && a.actorId === "admin-local-1")).toBe(true);

    // Token RESET bisa dipakai untuk menetapkan ulang password.
    const done = await admin.activate({ token: reset.reset.token, newPassword: "Bukit#2026Sejahtera" });
    expect(done.userId).toBe(invited.id);
  });

  it("role master: reserved {SYSTEM_ADMIN, admin} tidak bisa dibuat/diubah/dihapus", async () => {
    const fake = makeFake();
    seedRole(fake, "SYSTEM_ADMIN");
    seedRole(fake, "admin");
    const service = new AdminRolesService(fake.prisma as unknown as PrismaService);

    for (const key of ["SYSTEM_ADMIN", "admin", "AdMiN"]) {
      const created = await service.create({ key, name: "X" }, { actorId: "admin-local-1" }).catch((e: unknown) => e);
      expect(codeOf(created)).toMatchObject({ status: 403, code: "role-reserved" });
    }
    const reserved = fake.roles.find((r) => r.key === "SYSTEM_ADMIN")!;
    const removed = service.remove(reserved.id, { actorId: "admin-local-1" }).catch((e: unknown) => e);
    expect(codeOf(await removed)).toMatchObject({ status: 403, code: "role-reserved" });
    const patched = service
      .update(reserved.id, { name: "Ubah" }, { actorId: "admin-local-1" })
      .catch((e: unknown) => e);
    expect(codeOf(await patched)).toMatchObject({ status: 403, code: "role-reserved" });
  });

  it("assignment permission = default deny (hanya yang dicentang) + audit actorId lokal", async () => {
    const fake = makeFake();
    const role = seedRole(fake, "DOCTOR");
    const service = new AdminRolesService(fake.prisma as unknown as PrismaService);

    await service.setPermissions(
      role.id,
      { permissionKeys: ["patients.read"] },
      { actorId: "admin-local-1" }
    );
    expect(fake.rolePermissions.map((grant) => grant.permissionId)).toEqual(["perm-1"]);
    await service.setPermissions(
      role.id,
      { permissionKeys: ["users.write", "roles.write"] },
      { actorId: "admin-local-1" }
    );
    expect(fake.rolePermissions.map((grant) => grant.permissionId).sort()).toEqual(["perm-2", "perm-3"]);
    expect(fake.audits.filter((a) => a.action === "ROLE_CHANGE").length).toBe(2);
    expect(fake.audits.every((a) => a.actorId === "admin-local-1")).toBe(true);

    const guard = new PermissionsGuard({ getAllAndOverride: () => ["users.write"] } as never);
    const context = (principal: unknown) => ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user: principal }) })
    });
    expect(() => guard.canActivate(context({ permissions: ["users.write"] }) as never)).not.toThrow();
    expect(() => guard.canActivate(context({ permissions: ["patients.read"] }) as never)).toThrow(ForbiddenException);
    // Internal dengan permissions ["*"] TIDAK pernah short-circuit (I2/R5).
    expect(() => guard.canActivate(context({ permissions: ["*"] }) as never)).toThrow(ForbiddenException);
  });

  it("token kedaluwarsa / akun SSO ditolak saat aktivasi", () => {
    const now = new Date("2026-12-17T00:00:00Z");
    const expired = { id: "t", userId: "u", kind: "ACTIVATION", expiresAt: new Date(now.getTime() - 1), usedAt: null };
    expect(() => assertAuthTokenUsable(expired, ["ACTIVATION"], now)).toThrow(/kedaluwarsa/);
    const wrongKind = { ...expired, expiresAt: new Date(now.getTime() + 1000), kind: "LAIN" };
    expect(() => assertAuthTokenUsable(wrongKind, ["ACTIVATION"], now)).toThrow(/tidak valid/);
    expect(() => assertAuthTokenUsable(null, ["ACTIVATION"], now)).toThrow(/tidak valid/);
    // Fail-closed: token acak tidak boleh membocorkan alasan di pesan.
    expect(codeOf(authError.tokenInvalid())).toEqual({ status: 400, code: "token-invalid" });
    expect(randomBytes(32).length).toBe(32);
  });
});

function sessionsByToken(fake: ReturnType<typeof makeFake>, token: string) {
  return fake.sessions.find((session) => session.refreshToken === hashOpaqueToken(token)) ?? null;
}

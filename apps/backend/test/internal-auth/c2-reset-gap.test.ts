/**
 * Batch 2 / Item C — acceptance test gap reset/aktivasi (C-T08, C-T03, C-T06).
 * Runner: `bun test test/internal-auth/c2-reset-gap.test.ts` dari apps/backend.
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & ConfigService di-FAKE (in-memory). Email contoh = domain `.invalid`.
 */

import "reflect-metadata";

import type { HttpException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { AdminUsersService } from "../../src/modules/admin/admin-users.service";
import type { AuditLogsService } from "../../src/modules/audit-logs/audit-logs.service";
import { authTokenLink } from "../../src/modules/auth/internal-auth-token.util";
import { InternalLoginService } from "../../src/modules/auth/internal-login.service";
import { hashOpaqueToken } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import type { JwtPayload } from "../../src/modules/auth/types";
import { UsersService } from "../../src/modules/users/users.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type User = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  passwordHash: string | null;
  supabaseSub: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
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
type Session = {
  id: string;
  userId: string;
  refreshToken: string;
  expiresAt: Date;
  absoluteExpiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};
type Role = { id: string; key: string; name: string; description: string | null; isSystem: boolean };

function makeFake() {
  const users: User[] = [];
  const tokens: Token[] = [];
  const sessions: Session[] = [];
  const roles: Role[] = [];
  const assignedRoles: Array<{ userId: string; roleId: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const hospitals = [
    { id: "hospital-a", code: "RS-A", name: "RS A", status: "ACTIVE", createdAt: new Date("2026-01-01T00:00:00Z") },
    { id: "hospital-b", code: "RS-B", name: "RS B", status: "ACTIVE", createdAt: new Date("2026-01-02T00:00:00Z") }
  ];
  let seq = 0;
  let txCount = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const withRoles = (user: User) => ({
    ...user,
    roles: assignedRoles
      .filter((grant) => grant.userId === user.id)
      .map((grant) => ({ role: { key: roles.find((role) => role.id === grant.roleId)?.key ?? "" } }))
  });

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        users.find((user) => (where.id && user.id === where.id) || (where.email && user.email === where.email))
          ? withRoles(users.find((user) => (where.id && user.id === where.id) || (where.email && user.email === where.email))!)
          : null,
      findFirst: async ({ where }: { where: { email?: string; supabaseSub?: null; passwordHash?: unknown } }) => {
        const found = users.find(
          (user) =>
            user.email === where.email &&
            user.supabaseSub === null &&
            (where.passwordHash !== undefined ? user.passwordHash !== null : true)
        );
        return found ? withRoles(found) : null;
      },
      findMany: async () => users.map(withRoles),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: User = {
          id: nextId("usr"),
          email: String(data.email),
          name: String(data.name),
          status: String(data.status),
          hospitalId: (data.hospitalId as string | null | undefined) ?? null,
          departmentId: (data.departmentId as string | null | undefined) ?? null,
          passwordHash: (data.passwordHash as string | null | undefined) ?? null,
          supabaseSub: (data.supabaseSub as string | null | undefined) ?? null,
          failedLoginAttempts: 0,
          lockedUntil: null
        };
        users.push(row);
        return withRoles(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
        const row = users.find((user) => user.id === where.id);
        if (!row) throw new Error("user-not-found");
        Object.assign(row, data);
        return withRoles(row);
      }
    },
    role: {
      findMany: async ({ where }: { where?: { key?: { in?: string[] } } } = {}) =>
        where?.key?.in ? roles.filter((role) => where.key?.in?.includes(role.key)) : [...roles]
    },
    userRole: {
      createMany: async ({ data }: { data: Array<{ userId: string; roleId: string }> }) => {
        assignedRoles.push(...data);
        return { count: data.length };
      },
      findMany: async ({ where }: { where: { userId: string } }) =>
        assignedRoles
          .filter((grant) => grant.userId === where.userId)
          .map((grant) => ({ role: { key: roles.find((role) => role.id === grant.roleId)?.key ?? "" } })),
      deleteMany: async () => ({ count: 0 })
    },
    hospital: {
      findFirst: async ({ where }: { where: { status: string } }) =>
        hospitals.find((hospital) => hospital.status === where.status) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        hospitals.find((hospital) => hospital.id === where.id) ?? null
    },
    userAuthToken: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) =>
        tokens.find((token) => token.tokenHash === where.tokenHash) ?? null,
      create: async ({ data }: { data: Omit<Token, "id"> }) => {
        // Prisma default: usedAt NULL bila tidak dikirim.
        const row: Token = { id: nextId("tok"), usedAt: null, ...data };
        tokens.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data
      }: {
        where: { id?: string; userId?: string; kind?: string | { in?: string[] }; usedAt?: null };
        data: Partial<Token>;
      }) => {
        let count = 0;
        for (const token of tokens) {
          if (where.id && token.id !== where.id) continue;
          if (where.userId && token.userId !== where.userId) continue;
          if (typeof where.kind === "string" && token.kind !== where.kind) continue;
          if (where.kind && typeof where.kind === "object" && where.kind.in && !where.kind.in.includes(token.kind)) continue;
          if (where.usedAt === null && token.usedAt !== null) continue;
          Object.assign(token, data);
          count += 1;
        }
        return { count };
      }
    },
    userSession: {
      findUnique: async ({ where }: { where: { refreshToken?: string; id?: string } }) =>
        sessions.find(
          (session) =>
            (where.id && session.id === where.id) ||
            (where.refreshToken && session.refreshToken === where.refreshToken)
        ) ?? null,
      findMany: async () => [...sessions],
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
        const row = sessions.find((session) => session.id === where.id);
        if (!row) throw new Error("session-not-found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({
        where,
        data
      }: {
        where: { userId?: string; revokedAt?: null };
        data: Partial<Session>;
      }) => {
        let count = 0;
        for (const session of sessions) {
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
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      txCount += 1;
      return fn(prisma);
    }
  };

  const seedRole = (key: string) => {
    const row: Role = { id: `role-${key.toLowerCase()}`, key, name: key, description: null, isSystem: true };
    roles.push(row);
    return row;
  };

  return { prisma, users, tokens, sessions, roles, audits, hospitals, assignedRoles, seedRole, getTxCount: () => txCount };
}

const fakeConfig = {
  get: (_key: string, fallback?: unknown) => (fallback === undefined ? "https://simrs.nathara.ac.id" : fallback)
} as unknown as ConfigService;

const auditStub = { create: async () => undefined } as unknown as AuditLogsService;
const ssoActor = { principalKind: "ADMIN_SSO", roles: [] } as unknown as JwtPayload;

function codeOf(error: unknown): { status: number; code: string } {
  const http = error as HttpException;
  const response = http?.getResponse?.() as { code?: string } | string | undefined;
  return {
    status: typeof http?.getStatus === "function" ? http.getStatus() : 0,
    code: typeof response === "object" && response ? response.code ?? "" : ""
  };
}

function service(fake: ReturnType<typeof makeFake>) {
  return {
    users: new UsersService(fake.prisma as unknown as PrismaService, auditStub, fakeConfig),
    admin: new AdminUsersService(fake.prisma as unknown as PrismaService, fakeConfig)
  };
}

// ───────────────────────────── acceptance ─────────────────────────────

describe("Batch 2 / C — reset gap (C2-a, C2-b, C2-c)", () => {
  it("C-T08: POST /users → token aktivasi sekali tampil, SATU transaksi, TANPA password default", async () => {
    const fake = makeFake();
    fake.seedRole("DOCTOR");
    const { users } = service(fake);

    const created = await users.create(
      "admin-local-1",
      { email: "dokter.contoh@example.invalid", name: "Dokter Contoh", roleKeys: ["DOCTOR"], hospitalId: "hospital-a" },
      ssoActor
    );

    expect(created.id).toBeString();
    expect(created.credentialStatus).toBe("PENDING");
    expect(created.activation.token.length).toBeGreaterThan(40);
    expect(created.activation.link).toBe(
      authTokenLink("https://simrs.nathara.ac.id", "ACTIVATION", created.activation.token)
    );
    expect(fake.getTxCount()).toBe(1);
    expect(fake.users[0]?.passwordHash).toBeNull();
    expect(fake.users[0]?.supabaseSub).toBeNull();
    expect(fake.tokens.length).toBe(1);
    expect(fake.tokens[0]?.kind).toBe("ACTIVATION");
    expect(fake.tokens[0]?.tokenHash).toBe(hashOpaqueToken(created.activation.token));
    expect(fake.tokens[0]?.tokenHash).not.toBe(created.activation.token);
    expect(fake.assignedRoles.length).toBe(1);
    expect(fake.audits.some((audit) => audit.action === "USER_CREATE")).toBe(true);
    // Audit TANPA email/PII.
    expect(JSON.stringify(fake.audits)).not.toContain("example.invalid");
  });

  it("C-T08: akun dari POST /users bisa aktivasi lalu login internal", async () => {
    const fake = makeFake();
    fake.seedRole("NURSE");
    const { users, admin } = service(fake);
    const created = await users.create(
      "admin-local-1",
      { email: "perawat.contoh@example.invalid", name: "Perawat Contoh", roleKeys: ["NURSE"] },
      ssoActor
    );

    const activated = await admin.activate({
      token: created.activation.token,
      newPassword: "S3muaKata#2026"
    });
    expect(activated.userId).toBe(created.id);
    expect(fake.users[0]?.passwordHash?.startsWith("$argon2id$")).toBe(true);
    expect(fake.tokens[0]?.usedAt).not.toBeNull();

    const sessions = new InternalSessionService(fake.prisma as unknown as PrismaService, fakeConfig);
    const login = new InternalLoginService(fake.prisma as unknown as PrismaService, fakeConfig, sessions);
    const issued = await login.login({ email: created.email, password: "S3muaKata#2026" });
    expect(issued.token.length).toBeGreaterThan(40);
    expect(fake.sessions.length).toBeGreaterThan(0);

    const listed = await users.list(ssoActor);
    expect(listed[0]?.credentialStatus).toBe("SET");
  });

  it("C-T03/C2: regenerasi reset membuat token lama (reset DAN aktivasi) tidak berlaku", async () => {
    const fake = makeFake();
    fake.seedRole("CASHIER");
    const { users, admin } = service(fake);
    const created = await users.create(
      "admin-local-1",
      { email: "kasir.contoh@example.invalid", name: "Kasir Contoh", roleKeys: ["CASHIER"] },
      ssoActor
    );

    const first = await admin.resetPassword(created.id, { actorId: "admin-local-1" });
    const second = await admin.resetPassword(created.id, { actorId: "admin-local-1" });
    expect(first.reset.token).not.toBe(second.reset.token);

    const reuse = await admin
      .activate({ token: first.reset.token, newPassword: "Lama12345678!" })
      .catch((error: unknown) => error);
    expect(codeOf(reuse)).toMatchObject({ status: 400, code: "token-invalid" });

    const oldActivation = await admin
      .activate({ token: created.activation.token, newPassword: "Lama12345678!" })
      .catch((error: unknown) => error);
    expect(codeOf(oldActivation)).toMatchObject({ status: 400, code: "token-invalid" });

    const fresh = await admin.activate({ token: second.reset.token, newPassword: "Baru12345678!" });
    expect(fresh.userId).toBe(created.id);
    // Hanya 2 audit penerbitan yang membawa `invalidatedTokens`.
    expect(
      fake.audits.filter(
        (audit) =>
          audit.action === "RESET_PASSWORD" &&
          (audit.metadata as { invalidatedTokens?: number } | undefined)?.invalidatedTokens !== undefined
      ).length
    ).toBe(2);
  });

  it("C2-b: HOSPITAL_ADMIN hanya reset staf RS-nya; tenant/izin/akun SSO/SYSTEM_ADMIN ditolak", async () => {
    const fake = makeFake();
    fake.seedRole("RECEPTIONIST");
    fake.seedRole("SYSTEM_ADMIN");
    const { admin } = service(fake);
    const receptionist = await admin.invite(
      { email: "resepsionis.contoh@example.invalid", name: "Resepsionis Contoh", roleKeys: ["RECEPTIONIST"], hospitalId: "hospital-a" },
      { actorId: "admin-local-1" }
    );
    const otherHospital = await admin.invite(
      { email: "resepsionis.b@example.invalid", name: "Resepsionis B", roleKeys: ["RECEPTIONIST"], hospitalId: "hospital-b" },
      { actorId: "admin-local-1" }
    );
    const systemAdmin = await admin.invite(
      { email: "sys.contoh@example.invalid", name: "Sys Contoh", roleKeys: ["SYSTEM_ADMIN"], hospitalId: "hospital-a" }
    ).catch((error: unknown) => error);
    // Reserved role ditolak saat invite → buat target SYSTEM_ADMIN langsung di fake.
    expect(codeOf(systemAdmin)).toMatchObject({ status: 403, code: "role-reserved" });
    const sysUser: User = {
      id: "usr-sys",
      email: "sys.internal@example.invalid",
      name: "Sys Internal",
      status: "ACTIVE",
      hospitalId: "hospital-a",
      departmentId: null,
      passwordHash: null,
      supabaseSub: null,
      failedLoginAttempts: 0,
      lockedUntil: null
    };
    fake.users.push(sysUser);
    fake.assignedRoles.push({ userId: sysUser.id, roleId: "role-system_admin" });

    const actor = {
      actorId: "hospital-admin-local",
      permissions: ["users.write"],
      hospitalId: "hospital-a"
    };

    // Beda RS → 404 (anti-enumerasi).
    const cross = await admin.resetPasswordForStaff({ userId: otherHospital.id }, actor).catch((error: unknown) => error);
    expect(codeOf(cross)).toMatchObject({ status: 404 });

    // SYSTEM_ADMIN → 403.
    const reserved = await admin.resetPasswordForStaff({ userId: sysUser.id }, actor).catch((error: unknown) => error);
    expect(codeOf(reserved)).toMatchObject({ status: 403, code: "role-reserved" });

    // Tanpa izin users.write → 403.
    const noPerm = await admin
      .resetPasswordForStaff({ userId: receptionist.id }, { ...actor, permissions: ["users.read"] })
      .catch((error: unknown) => error);
    expect(codeOf(noPerm)).toMatchObject({ status: 403, code: "insufficient-permissions" });

    // Tanpa tenant → 403 tenant-missing.
    const noTenant = await admin
      .resetPasswordForStaff({ userId: receptionist.id }, { ...actor, hospitalId: null })
      .catch((error: unknown) => error);
    expect(codeOf(noTenant)).toMatchObject({ status: 403, code: "tenant-missing" });

    // Akun SSO → 403.
    const ssoUser = fake.users.find((user) => user.id === receptionist.id)!;
    ssoUser.supabaseSub = "sso-sub-contoh";
    const sso = await admin.resetPasswordForStaff({ userId: receptionist.id }, actor).catch((error: unknown) => error);
    expect(codeOf(sso)).toMatchObject({ status: 403, code: "sso-account" });
    ssoUser.supabaseSub = null;

    // Staf RS sendiri → link sekali + audit reason internal.
    const ok = await admin.resetPasswordForStaff({ userId: receptionist.id }, actor);
    expect(ok.userId).toBe(receptionist.id);
    expect(ok.reset.token.length).toBeGreaterThan(40);
    expect(
      fake.audits.some(
        (audit) =>
          audit.action === "RESET_PASSWORD" &&
          (audit.metadata as { reason?: string } | undefined)?.reason === "hospital-admin-reset"
      )
    ).toBe(true);
    // Token aktivasi lama ikut dicabut saat regenerasi.
    const staleActivation = await admin
      .activate({ token: receptionist.activation.token, newPassword: "Lama12345678!" })
      .catch((error: unknown) => error);
    expect(codeOf(staleActivation)).toMatchObject({ status: 400, code: "token-invalid" });
  });

  it("SA-0028 / sec F-2: resetPasswordForStaff memblok ADMIN, HOSPITAL_ADMIN (403) & PATIENT (404)", async () => {
    const fake = makeFake();
    fake.seedRole("NURSE");
    fake.seedRole("ADMIN");
    fake.seedRole("HOSPITAL_ADMIN");
    fake.seedRole("PATIENT");
    const { admin } = service(fake);

    const actor = {
      actorId: "hospital-admin-local",
      permissions: ["users.write"],
      hospitalId: "hospital-a"
    };
    const addTarget = (id: string, roleKey: string) => {
      const user: User = {
        id,
        email: `${id}@example.invalid`,
        name: id,
        status: "ACTIVE",
        hospitalId: "hospital-a",
        departmentId: null,
        passwordHash: null,
        supabaseSub: null,
        failedLoginAttempts: 0,
        lockedUntil: null
      };
      fake.users.push(user);
      fake.assignedRoles.push({ userId: id, roleId: `role-${roleKey.toLowerCase()}` });
      return id;
    };
    const nurse = addTarget("usr-nurse", "NURSE");
    const legacyAdmin = addTarget("usr-admin", "ADMIN");
    const hospitalAdmin = addTarget("usr-ha", "HOSPITAL_ADMIN");
    const patient = addTarget("usr-patient", "PATIENT");

    expect(codeOf(await admin.resetPasswordForStaff({ userId: legacyAdmin }, actor).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "role-reserved" });
    expect(codeOf(await admin.resetPasswordForStaff({ userId: hospitalAdmin }, actor).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "role-reserved" });
    expect(codeOf(await admin.resetPasswordForStaff({ userId: patient }, actor).catch((e: unknown) => e)))
      .toMatchObject({ status: 404 });
    expect((await admin.resetPasswordForStaff({ userId: nurse }, actor)).userId).toBe(nurse);
  });

  it("C2-b/C2-c: jalur /password/reset HANYA menerima token RESET", async () => {
    const fake = makeFake();
    fake.seedRole("PHARMACIST");
    const { users, admin } = service(fake);
    const created = await users.create(
      "admin-local-1",
      { email: "apoteker.contoh@example.invalid", name: "Apoteker Contoh", roleKeys: ["PHARMACIST"] },
      ssoActor
    );
    const rejected = await admin
      .activate({ token: created.activation.token, newPassword: "Baru12345678!" }, {}, ["RESET"])
      .catch((error: unknown) => error);
    expect(codeOf(rejected)).toMatchObject({ status: 400, code: "token-invalid" });

    const reset = await admin.resetPassword(created.id, { actorId: "admin-local-1" });
    const accepted = await admin.activate({ token: reset.reset.token, newPassword: "Baru12345678!" }, {}, ["RESET"]);
    expect(accepted.userId).toBe(created.id);
  });
});

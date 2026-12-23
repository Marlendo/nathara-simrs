/**
 * SA-SIMRS-0028 / DEV-SIMRS-0048 — acceptance test staff tenant-scoped.
 * Runner: `bun test apps/backend/test/internal-auth/staff-tenant-users.test.ts`
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & Config di-FAKE (in-memory), email contoh domain `.invalid`.
 * Cakupan AT-BE-01..10 + sec F-1 (CSRF eksplisit) + F-2 (reserved role).
 * Catatan: modul controller/DTO berdekorator tidak di-import di runner Bun
 * ini (keterbatasan decorator Bun 1.4.4); wiring diverifikasi lewat scan
 * statis, logika bisnis & guard diuji fungsional.
 */

import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { HttpException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { AdminUsersService } from "../../src/modules/admin/admin-users.service";
import { CsrfGuard } from "../../src/modules/auth/csrf.guard";
import { AUTH_TOKEN_TTL_MS, authTokenLink } from "../../src/modules/auth/internal-auth-token.util";
import { authError } from "../../src/modules/auth/internal-auth.errors";
import { INTERNAL_CSRF_COOKIE, hashOpaqueToken, internalCsrfCookieHeader } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import { RequireHospitalAdminGuard } from "../../src/modules/auth/require-hospital-admin.guard";
import { UsersService } from "../../src/modules/users/users.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

type UserRow = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  passwordHash: string | null;
  supabaseSub: string | null;
};
type TokenRow = {
  id: string;
  userId: string;
  kind: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdBy: string | null;
};

const ALL_ROLES = [
  "DOCTOR", "NURSE", "CASHIER", "PHARMACIST", "RADIOLOGIST", "LAB_ANALYST",
  "RECEPTIONIST", "SYSTEM_ADMIN", "ADMIN", "HOSPITAL_ADMIN", "PATIENT"
];

function makeFake() {
  const users: UserRow[] = [];
  const roles = ALL_ROLES.map((key) => ({ id: `role-${key.toLowerCase()}`, key, name: key }));
  const assignedRoles: Array<{ userId: string; roleId: string; assignedBy: string | null }> = [];
  const tokens: TokenRow[] = [];
  const audits: Array<Record<string, unknown>> = [];
  let seq = 0;
  let txDepth = 0;
  let auditInTx = false;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const withRoles = (user: UserRow) => ({
    ...user,
    roles: assignedRoles
      .filter((g) => g.userId === user.id)
      .map((g) => ({ role: roles.find((r) => r.id === g.roleId) }))
  });

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        const row = users.find(
          (u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)
        );
        return row ? withRoles(row) : null;
      },
      findMany: async (args: {
        where?: { hospitalId?: string; NOT?: unknown[] };
        orderBy?: { createdAt: string };
        skip?: number;
        take?: number;
      }) => {
        const reserved = new Set(["SYSTEM_ADMIN", "ADMIN", "PATIENT"]);
        let rows = users.filter(
          (u) =>
            (!args.where?.hospitalId || u.hospitalId === args.where.hospitalId) &&
            !assignedRoles
              .filter((g) => g.userId === u.id)
              .some((g) => reserved.has(roles.find((r) => r.id === g.roleId)?.key ?? ""))
        );
        rows = [...rows].slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? rows.length));
        return rows.map(withRoles);
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: UserRow = {
          id: nextId("usr"),
          email: String(data.email),
          name: String(data.name),
          status: String(data.status),
          hospitalId: (data.hospitalId as string | null | undefined) ?? null,
          departmentId: (data.departmentId as string | null | undefined) ?? null,
          passwordHash: (data.passwordHash as string | null | undefined) ?? null,
          supabaseSub: (data.supabaseSub as string | null | undefined) ?? null
        };
        users.push(row);
        const nested = data.roles as { create?: Array<{ roleId: string; assignedBy?: string | null }> } | undefined;
        for (const grant of nested?.create ?? []) {
          assignedRoles.push({ userId: row.id, roleId: grant.roleId, assignedBy: grant.assignedBy ?? null });
        }
        return withRoles(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = users.find((u) => u.id === where.id);
        if (!row) throw new Error("user-not-found");
        Object.assign(row, data);
        return withRoles(row);
      }
    },
    role: {
      findMany: async ({ where }: { where?: { key?: { in?: string[] } } } = {}) =>
        where?.key?.in ? roles.filter((r) => where.key!.in!.includes(r.key)) : [...roles]
    },
    userAuthToken: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) =>
        tokens.find((t) => t.tokenHash === where.tokenHash) ?? null,
      create: async ({ data }: { data: Omit<TokenRow, "id" | "usedAt"> }) => {
        const row: TokenRow = { id: nextId("tok"), usedAt: null, ...data };
        tokens.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data
      }: {
        where: { id?: string; userId?: string; kind?: string | { in?: string[] }; usedAt?: null };
        data: Partial<TokenRow>;
      }) => {
        let count = 0;
        for (const t of tokens) {
          if (where.id && t.id !== where.id) continue;
          if (where.userId && t.userId !== where.userId) continue;
          if (where.usedAt === null && t.usedAt !== null) continue;
          if (typeof where.kind === "string" && t.kind !== where.kind) continue;
          if (where.kind && typeof where.kind === "object" && !where.kind.in?.includes(t.kind)) continue;
          Object.assign(t, data);
          count += 1;
        }
        return { count };
      }
    },
    userSession: {
      updateMany: async () => ({ count: 0 })
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (txDepth > 0) auditInTx = true;
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      txDepth += 1;
      try {
        return await fn(prisma);
      } finally {
        txDepth -= 1;
      }
    }
  } as unknown as PrismaService;

  const seed = (
    id: string,
    email: string,
    hospitalId: string | null,
    roleKeys: string[],
    extra: Partial<UserRow> = {}
  ) => {
    users.push({
      id,
      email,
      name: `Nama ${id}`,
      status: "ACTIVE",
      hospitalId,
      departmentId: null,
      passwordHash: null,
      supabaseSub: null,
      ...extra
    });
    for (const key of roleKeys) {
      assignedRoles.push({
        userId: id,
        roleId: roles.find((r) => r.key === key)!.id,
        assignedBy: null
      });
    }
  };

  return {
    prisma,
    users,
    tokens,
    audits,
    assignedRoles,
    seed,
    get auditInSameTransaction() { return auditInTx; }
  };
}

const fakeConfig = {
  get: (_key: string, fallback?: unknown) => (fallback === undefined ? "https://simrs.nathara.ac.id" : fallback)
} as unknown as ConfigService;

function services(fake: ReturnType<typeof makeFake>) {
  return {
    users: new UsersService(fake.prisma, {} as never, fakeConfig),
    admin: new AdminUsersService(fake.prisma, fakeConfig)
  };
}

function codeOf(error: unknown): { status: number; code?: string; message?: string } {
  const http = error as HttpException;
  const response = http?.getResponse?.() as { code?: string; message?: string } | string | undefined;
  return {
    status: typeof http?.getStatus === "function" ? http.getStatus() : 0,
    code: typeof response === "object" && response ? response.code : undefined,
    message: typeof response === "object" && response ? response.message : undefined
  };
}

const csrfHeaders = {
  origin: "https://simrs.nathara.ac.id",
  cookie: internalCsrfCookieHeader("csrf-satu", 3600),
  "x-csrf-token": "csrf-satu"
};

// ───────────────────────────── AT-BE-01..06 ─────────────────────────────

describe("SA-0028 — create/update staff tenant-scoped", () => {
  it("AT-BE-01/02: create selalu ke RS principal, response tanpa hospitalId, audit transaksional tanpa PII", async () => {
    const fake = makeFake();
    fake.seed("ha-a", "ha@rs-a.invalid", "rs-a", ["HOSPITAL_ADMIN"]);
    fake.seed("other-b", "staf@rs-b.invalid", "rs-b", ["NURSE"]);
    const { users } = services(fake);

    const result = await users.createStaffForInternal(
      "ha-a",
      "rs-a",
      { email: "  Baru@RS-A.INVALID  ", name: "  Staf Baru  ", roleKeys: ["NURSE", "CASHIER"] }
    );

    expect(result.email).toBe("baru@rs-a.invalid");
    expect(result.name).toBe("Staf Baru");
    expect(result.roles).toEqual(["CASHIER", "NURSE"]);
    expect(result.activation.token.length).toBeGreaterThanOrEqual(43);
    expect(result.activation.link).toBe(
      authTokenLink("https://simrs.nathara.ac.id", "ACTIVATION", result.activation.token)
    );
    expect(Object.keys(result).sort()).toEqual(["activation", "email", "id", "name", "roles"]);

    const created = fake.users.find((u) => u.id === result.id)!;
    expect(created.hospitalId).toBe("rs-a");
    expect(created.passwordHash).toBeNull();
    expect(created.supabaseSub).toBeNull();
    expect(fake.users.find((u) => u.id === "other-b")?.hospitalId).toBe("rs-b");

    expect(fake.tokens).toHaveLength(1);
    expect(fake.tokens[0]).toMatchObject({ userId: result.id, kind: "ACTIVATION", createdBy: "ha-a" });
    expect(fake.tokens[0]?.tokenHash).toBe(hashOpaqueToken(result.activation.token));
    expect(fake.tokens[0]?.tokenHash).not.toBe(result.activation.token);
    expect(fake.tokens[0]?.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(AUTH_TOKEN_TTL_MS);
    expect(fake.assignedRoles.filter((g) => g.userId === result.id).map((g) => g.assignedBy)).toEqual(["ha-a", "ha-a"]);

    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "USER_CREATE",
      module: "USER_MANAGEMENT",
      entity: "User",
      entityId: result.id,
      actorId: "ha-a",
      hospitalId: "rs-a",
      status: "SUCCESS",
      metadata: { roles: ["CASHIER", "NURSE"], hospitalId: "rs-a", door: "internal" }
    });
    expect(JSON.stringify(fake.audits)).not.toContain("baru@rs-a.invalid");
    expect(fake.auditInSameTransaction).toBe(true);
  });

  it("AT-BE-03: roleKeys divalidasi UNCONDITIONAL — reserved/PATIENT 403, unknown/kosong 400", async () => {
    const fake = makeFake();
    const { users } = services(fake);
    for (const key of ["SYSTEM_ADMIN", "ADMIN", "HOSPITAL_ADMIN", "PATIENT"]) {
      expect(
        codeOf(await users.createStaffForInternal("ha-a", "rs-a", {
          email: `u-${key.toLowerCase()}@rs-a.invalid`, name: "Staf Uji", roleKeys: ["NURSE", key]
        }).catch((e: unknown) => e))
      ).toMatchObject({ status: 403, code: "role-reserved" });
    }
    expect(
      codeOf(await users.createStaffForInternal("ha-a", "rs-a", {
        email: "unknown@rs-a.invalid", name: "Staf Uji", roleKeys: ["UNKNOWN"]
      }).catch((e: unknown) => e))
    ).toMatchObject({ status: 400, code: "validation-failed" });
    expect(
      codeOf(await users.createStaffForInternal("ha-a", "rs-a", {
        email: "empty@rs-a.invalid", name: "Staf Uji", roleKeys: []
      }).catch((e: unknown) => e))
    ).toMatchObject({ status: 400, code: "validation-failed" });
    expect(fake.users).toHaveLength(0);
  });

  it("AT-BE-04: email duplikat 409; token aktivasi sekali pakai", async () => {
    const fake = makeFake();
    const { users, admin } = services(fake);
    const first = await users.createStaffForInternal("ha-a", "rs-a", {
      email: "staf@rs-a.invalid", name: "Staf Satu", roleKeys: ["DOCTOR"]
    });
    expect(codeOf(await users.createStaffForInternal("ha-a", "rs-a", {
      email: "STAF@RS-A.INVALID", name: "Staf Dua", roleKeys: ["NURSE"]
    }).catch((e: unknown) => e))).toMatchObject({ status: 409, code: "validation-failed" });

    const activated = await admin.activate({ token: first.activation.token, newPassword: "S3muaKata#2026" });
    expect(activated.userId).toBe(first.id);
    expect(codeOf(await admin.activate({
      token: first.activation.token, newPassword: "S3muaKata#2026"
    }).catch((e: unknown) => e))).toMatchObject({ status: 400, code: "token-invalid" });
  });

  it("AT-BE-05: update target lintas RS 404; reserved 403; PATIENT 404; SSO 403; self-DISABLED 400", async () => {
    const fake = makeFake();
    fake.seed("ha-a", "ha@rs-a.invalid", "rs-a", ["HOSPITAL_ADMIN"]);
    fake.seed("nurse-a", "nurse@rs-a.invalid", "rs-a", ["NURSE"]);
    fake.seed("doctor-b", "doctor@rs-b.invalid", "rs-b", ["DOCTOR"]);
    fake.seed("sys-a", "sys@rs-a.invalid", "rs-a", ["SYSTEM_ADMIN"]);
    fake.seed("admin-a", "admin@rs-a.invalid", "rs-a", ["ADMIN"]);
    fake.seed("ha-2", "ha2@rs-a.invalid", "rs-a", ["HOSPITAL_ADMIN"]);
    fake.seed("patient-a", "patient@rs-a.invalid", "rs-a", ["PATIENT"]);
    fake.seed("sso-a", "sso@rs-a.invalid", "rs-a", ["RECEPTIONIST"], { supabaseSub: "sso-sub" });
    const { users } = services(fake);
    const input = { name: "Ubah Nama" };

    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "doctor-b", input).catch((e: unknown) => e)))
      .toMatchObject({ status: 404 });
    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "missing", input).catch((e: unknown) => e)))
      .toMatchObject({ status: 404 });
    for (const id of ["sys-a", "admin-a", "ha-2", "ha-a"]) {
      expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", id, input).catch((e: unknown) => e)))
        .toMatchObject({ status: 403, code: "role-reserved" });
    }
    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "patient-a", input).catch((e: unknown) => e)))
      .toMatchObject({ status: 404 });
    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "sso-a", input).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "sso-account" });
    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "ha-a", { status: "DISABLED" }).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "role-reserved" });
  });

  it("AT-BE-06: update whitelist nama/email/status, audit transaksional tanpa PII, email bentrok 409", async () => {
    const fake = makeFake();
    fake.seed("ha-a", "ha@rs-a.invalid", "rs-a", ["HOSPITAL_ADMIN"]);
    fake.seed("nurse-a", "nurse@rs-a.invalid", "rs-a", ["NURSE"], { passwordHash: "hash-contoh" });
    fake.seed("cashier-a", "cashier@rs-a.invalid", "rs-a", ["CASHIER"]);
    const { users } = services(fake);

    const updated = await users.updateStaffForInternal("ha-a", "rs-a", "nurse-a", {
      email: "  NURSE.BARU@RS-A.INVALID  ", name: "  Perawat Baru  ", status: "DISABLED"
    });
    expect(Object.keys(updated).sort()).toEqual([
      "createdAt", "credentialStatus", "departmentId", "email", "id", "name", "roles", "status", "updatedAt"
    ]);
    expect(updated).toMatchObject({ email: "nurse.baru@rs-a.invalid", name: "Perawat Baru", status: "DISABLED", credentialStatus: "SET" });
    expect(fake.audits[0]).toMatchObject({
      action: "USER_UPDATE",
      entityId: "nurse-a",
      actorId: "ha-a",
      hospitalId: "rs-a",
      metadata: { changed: ["name", "email", "status"], hospitalId: "rs-a", door: "internal" }
    });
    expect(JSON.stringify(fake.audits)).not.toContain("nurse.baru@rs-a.invalid");
    expect(fake.auditInSameTransaction).toBe(true);

    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "nurse-a", {
      email: "cashier@rs-a.invalid"
    }).catch((e: unknown) => e))).toMatchObject({ status: 409, code: "validation-failed" });
    expect(codeOf(await users.updateStaffForInternal("ha-a", "rs-a", "nurse-a", {}).catch((e: unknown) => e)))
      .toMatchObject({ status: 400, code: "validation-failed" });
  });

  it("AT-BE-07: reset target lintas RS 404; HOSPITAL_ADMIN 403; DOCTOR RS sendiri 200 RESET", async () => {
    const fake = makeFake();
    fake.seed("nurse-a", "nurse@rs-a.invalid", "rs-a", ["NURSE"]);
    fake.seed("doctor-b", "doctor@rs-b.invalid", "rs-b", ["DOCTOR"]);
    fake.seed("ha-2", "ha2@rs-a.invalid", "rs-a", ["HOSPITAL_ADMIN"]);
    const { admin } = services(fake);
    const actor = { actorId: "ha-a", permissions: ["users.write"], hospitalId: "rs-a" };

    expect(codeOf(await admin.resetPasswordForStaff({ userId: "doctor-b" }, actor).catch((e: unknown) => e)))
      .toMatchObject({ status: 404 });
    expect(codeOf(await admin.resetPasswordForStaff({ userId: "ha-2" }, actor).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "role-reserved" });
    const ok = await admin.resetPasswordForStaff({ userId: "nurse-a" }, actor);
    expect(ok.userId).toBe("nurse-a");
    expect(ok.reset.link).toContain("/reset-password?token=");
  });
});

// ───────────────────────────── Guard / CSRF / Tenant ─────────────────────────────

describe("SA-0028 / sec F-1, F-2 — guard, CSRF, tenant-missing", () => {
  const guardContext = (user: unknown) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user }), getResponse: () => ({}) }),
      getHandler: () => undefined,
      getClass: () => undefined
    }) as never;

  it("AT-BE-08: permission + HA assertion; SSO/Bearer 401 di pintu internal", async () => {
    const perm = new PermissionsGuard({ getAllAndOverride: () => ["users.write"] } as never);
    const haGuard = new RequireHospitalAdminGuard();
    expect(() => perm.canActivate(guardContext({ kind: "INTERNAL_STAFF", permissions: ["patients.read"] })))
      .toThrow();
    expect(() => haGuard.canActivate(guardContext({ roles: ["DOCTOR"], permissions: ["users.write"] })))
      .toThrow();
    expect(perm.canActivate(guardContext({ kind: "INTERNAL_STAFF", permissions: ["users.write"] })))
      .toBe(true);
    expect(haGuard.canActivate(guardContext({ roles: ["HOSPITAL_ADMIN"] }))).toBe(true);

    const session = new InternalSessionGuard({} as InternalSessionService, {
      getAllAndOverride: () => undefined
    } as never);
    const ctx = (headers: Record<string, string>) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ headers }), getResponse: () => ({}) }),
        getHandler: () => undefined,
        getClass: () => undefined
      }) as never;
    await expect(session.canActivate(ctx({ cookie: "simrs_sso=abc" }))).rejects.toMatchObject({ status: 401 });
    await expect(session.canActivate(ctx({ authorization: "Bearer abc" }))).rejects.toMatchObject({ status: 401 });
  });

  it("AT-BE-09: CsrfGuard menolak token tak cocok / origin asing; handler wajib pasangan cookie+header", () => {
    const guard = new CsrfGuard({ get: () => "https://simrs.nathara.ac.id" } as never);
    const ctx = (headers: Record<string, string>) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ method: "POST", headers }) }),
        getHandler: () => undefined,
        getClass: () => undefined
      }) as never;
    expect(() => guard.canActivate(ctx({
      ...csrfHeaders, "x-csrf-token": "lain"
    }))).toThrow(authError.csrfInvalid());
    expect(() => guard.canActivate(ctx({
      ...csrfHeaders, origin: "https://asing.invalid"
    }))).toThrow(authError.csrfOrigin());

    const controller = read("modules/auth/internal-auth.controller.ts");
    expect(controller).toContain("if (!cookieToken || !headerToken) throw authError.csrfInvalid();");
    expect(controller.match(/this\.assertCsrfDoubleSubmit\(req\);/g)?.length).toBe(3);
    expect(INTERNAL_CSRF_COOKIE).toBe("simrs_csrf");
  });

  it("AT-BE-10: hospitalId null → 403 tenant-missing di create/update/list/reset", async () => {
    const fake = makeFake();
    fake.seed("nurse-a", "nurse@rs-a.invalid", "rs-a", ["NURSE"]);
    const { users, admin } = services(fake);
    expect(codeOf(await users.createStaffForInternal("ha-a", null, {
      email: "x@rs-a.invalid", name: "Staf X", roleKeys: ["NURSE"]
    }).catch((e: unknown) => e))).toMatchObject({ status: 403, code: "tenant-missing" });
    expect(codeOf(await users.updateStaffForInternal("ha-a", null, "nurse-a", {
      name: "Ubah"
    }).catch((e: unknown) => e))).toMatchObject({ status: 403, code: "tenant-missing" });
    expect(codeOf(await users.listHospitalStaffForInternal(null, {}, ["users.read"]).catch((e: unknown) => e)))
      .toMatchObject({ status: 403, code: "tenant-missing" });
    expect(codeOf(await admin.resetPasswordForStaff(
      { userId: "nurse-a" },
      { actorId: "ha-a", permissions: ["users.write"], hospitalId: null }
    ).catch((e: unknown) => e))).toMatchObject({ status: 403, code: "tenant-missing" });
  });
});

// ───────────────────────────── Wiring statis kontrak ─────────────────────────────

const BE_SRC = join(import.meta.dir, "../../src");
const read = (path: string) => readFileSync(join(BE_SRC, path), "utf8");

describe("SA-0028 / sec F-1 — wiring controller & DTO whitelist", () => {
  const controller = read("modules/auth/internal-auth.controller.ts");

  for (const marker of ['@Post("staff")', '@Put("staff/:id")']) {
    it(`${marker}: guard berlapis, CSRF eksplisit, throttle long 20/menit`, () => {
      const idx = controller.indexOf(marker);
      expect(idx).toBeGreaterThan(-1);
      const block = controller.slice(idx, idx + 900);
      expect(block).toContain("@SkipThrottle({ login: true })");
      expect(block).toContain("@UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)");
      expect(block).toContain('@RequirePermissions("users.write")');
      expect(block).toContain('@InternalAudience("staff")');
      expect(block).toContain("this.assertCsrfDoubleSubmit(req)");
      expect(block).toContain("if (!req.user.hospitalId) throw authError.tenantMissing();");
      expect(block).toContain('@Throttle({ long: { limit: 20, ttl: 60000 } })');
    });
  }

  it('@Post("password/forgot"): guard HA + CSRF eksplisit + throttle login 5/menit', () => {
    const idx = controller.indexOf('@Post("password/forgot")');
    expect(idx).toBeGreaterThan(-1);
    const block = controller.slice(idx, idx + 900);
    expect(block).toContain('@Throttle({ login: { limit: 5, ttl: 60000 } })');
    expect(block).toContain("@UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)");
    expect(block).toContain('@RequirePermissions("users.write")');
    expect(block).toContain("this.assertCsrfDoubleSubmit(req)");
  });

  it("DTO create/update: whitelist ketat, tanpa hospitalId/passwordHash/supabaseSub", () => {
    const codeOnly = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "");
    const create = codeOnly(read("modules/auth/dto/internal-create-staff.dto.ts"));
    const update = codeOnly(read("modules/auth/dto/internal-update-staff.dto.ts"));
    for (const banned of ["hospitalId", "departmentId", "passwordHash", "password", "supabaseSub", "roleIds"]) {
      expect(create, banned).not.toContain(banned);
      expect(update, banned).not.toContain(banned);
    }
    expect(create).toContain("roleKeys!: string[]");
    expect(create).toContain("@ArrayMinSize(1)");
    expect(create).toContain("@ArrayMaxSize(7)");
    expect(update).not.toContain("roleKeys");
    expect(update).toContain("status?:");
  });
});

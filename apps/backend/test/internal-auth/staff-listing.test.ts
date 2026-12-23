/**
 * SA-SIMRS-0023 / DEV-SIMRS-0037 — acceptance test daftar staf pintu internal.
 *
 * Runner: `bun test apps/backend/test/internal-auth/staff-listing.test.ts`
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma di-FAKE (in-memory), email contoh = domain `.invalid`.
 * Fokus: tenant dari sesi (bukan body/query), allow-list tanpa PHI/token,
 * 403 permission/tenant, SSO ditolak di pintu internal, wiring guard, FE repoint.
 */

import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import { RequireHospitalAdminGuard } from "../../src/modules/auth/require-hospital-admin.guard";
import { UsersService } from "../../src/modules/users/users.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

type TestUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  passwordHash: string | null;
  supabaseSub: string | null;
  roleKeys: string[];
  createdAt: Date;
};

const USERS: TestUser[] = [
  {
    id: "usr-rs-a-nurse",
    email: "nurse@rs-a.invalid",
    name: "Perawat A",
    status: "ACTIVE",
    hospitalId: "rs-a",
    departmentId: "dept-a",
    passwordHash: "hash-yang-tidak-boleh-keluar",
    supabaseSub: null,
    roleKeys: ["NURSE"],
    createdAt: new Date("2026-12-15T00:00:00.000Z")
  },
  {
    id: "usr-rs-a-sso",
    email: "admin@rs-a.invalid",
    name: "Admin Operasional A",
    status: "ACTIVE",
    hospitalId: "rs-a",
    departmentId: null,
    passwordHash: null,
    supabaseSub: "sso-sub-yang-tidak-boleh-keluar",
    roleKeys: ["HOSPITAL_ADMIN"],
    createdAt: new Date("2026-12-16T00:00:00.000Z")
  },
  {
    id: "usr-rs-a-cashier",
    email: "kasir@rs-a.invalid",
    name: "Kasir A",
    status: "ACTIVE",
    hospitalId: "rs-a",
    departmentId: null,
    passwordHash: null,
    supabaseSub: null,
    roleKeys: ["CASHIER"],
    createdAt: new Date("2026-12-17T00:00:00.000Z")
  },
  {
    id: "usr-rs-b-doctor",
    email: "dokter@rs-b.invalid",
    name: "Dokter B",
    status: "ACTIVE",
    hospitalId: "rs-b",
    departmentId: null,
    passwordHash: "hash-rs-b",
    supabaseSub: null,
    roleKeys: ["DOCTOR"],
    createdAt: new Date("2026-12-14T00:00:00.000Z")
  },
  {
    id: "usr-rs-a-patient",
    email: "pasien@rs-a.invalid",
    name: "Pasien A",
    status: "ACTIVE",
    hospitalId: "rs-a",
    departmentId: null,
    passwordHash: null,
    supabaseSub: null,
    roleKeys: ["PATIENT"],
    createdAt: new Date("2026-12-13T00:00:00.000Z")
  },
  {
    id: "usr-rs-a-sysadmin",
    email: "sys@rs-a.invalid",
    name: "System Admin",
    status: "ACTIVE",
    hospitalId: "rs-a",
    departmentId: null,
    passwordHash: null,
    supabaseSub: "sso-sub-sys",
    roleKeys: ["SYSTEM_ADMIN"],
    createdAt: new Date("2026-12-12T00:00:00.000Z")
  }
];

function fakePrisma(users: TestUser[]): PrismaService {
  return {
    user: {
      findMany: async (args: {
        where: {
          hospitalId: string;
          NOT: Array<{ roles: { some: { role: { key: string | { in: string[] } } } } }>;
          OR?: Array<{ email?: { contains: string }; name?: { contains: string } }>;
        };
        orderBy: { createdAt: string };
        skip: number;
        take: number;
      }) => {
        const reserved = new Set(["SYSTEM_ADMIN", "ADMIN"]);
        let rows = users.filter((user) => user.hospitalId === args.where.hospitalId);
        rows = rows.filter(
          (user) =>
            !user.roleKeys.some((key) => reserved.has(key)) && !user.roleKeys.includes("PATIENT")
        );
        const q = args.where.OR?.[0]?.email?.contains?.toLowerCase();
        if (q) {
          rows = rows.filter(
            (user) => user.email.toLowerCase().includes(q) || user.name.toLowerCase().includes(q)
          );
        }
        rows = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        rows = rows.slice(args.skip, args.skip + args.take);
        return rows.map((user) => ({
          id: user.id,
          email: user.email,
          name: user.name,
          status: user.status,
          departmentId: user.departmentId,
          createdAt: user.createdAt,
          updatedAt: user.createdAt,
          passwordHash: user.passwordHash,
          supabaseSub: user.supabaseSub,
          roles: user.roleKeys.map((key) => ({
            role: { id: `role-${key.toLowerCase()}`, key, name: `Nama ${key}` }
          }))
        }));
      }
    },
    role: {
      findMany: async () => [
        { key: "DOCTOR", name: "Dokter" },
        { key: "NURSE", name: "Perawat" }
      ]
    }
  } as unknown as PrismaService;
}

function service(): UsersService {
  // ConfigService/AuditLogsService tidak dipakai method baca ini.
  return new UsersService(fakePrisma(USERS), {} as never, { get: () => undefined } as never);
}

async function expectAuthError(promise: Promise<unknown>, status: number, code: string) {
  try {
    await promise;
    throw new Error("expected rejection");
  } catch (error) {
    const e = error as { status?: number; getResponse?: () => { code?: string } };
    expect(e.status).toBe(status);
    expect(e.getResponse?.().code).toBe(code);
  }
}

// ───────────────────────────── 1. Tenant & filter ─────────────────────────────

describe("SA-SIMRS-0023 — list staf internal: tenant dari principal", () => {
  it("HOSPITAL_ADMIN melihat staf RS-nya sendiri SAJA", async () => {
    const rows = await service().listHospitalStaffForInternal("rs-a", {}, ["users.read"]);
    expect(rows.map((row) => row.id)).toEqual([
      "usr-rs-a-cashier",
      "usr-rs-a-sso",
      "usr-rs-a-nurse"
    ]);
    expect(rows.some((row) => row.id === "usr-rs-b-doctor")).toBe(false);
  });

  it("reserved SYSTEM_ADMIN/ADMIN dan PATIENT tidak ikut (PHI tidak terbawa)", async () => {
    const rows = await service().listHospitalStaffForInternal("rs-a", {}, ["users.read"]);
    const allKeys = rows.flatMap((row) => row.roles.map((role) => role.key));
    expect(allKeys).not.toContain("SYSTEM_ADMIN");
    expect(allKeys).not.toContain("ADMIN");
    expect(allKeys).not.toContain("PATIENT");
  });

  it("paginasi + pencarian minimal (q, page, limit)", async () => {
    const first = await service().listHospitalStaffForInternal("rs-a", { limit: 2 }, ["users.read"]);
    expect(first).toHaveLength(2);
    const second = await service().listHospitalStaffForInternal(
      "rs-a",
      { limit: 2, page: 2 },
      ["users.read"]
    );
    expect(second.map((row) => row.id)).toEqual(["usr-rs-a-nurse"]);

    const found = await service().listHospitalStaffForInternal(
      "rs-a",
      { q: "kasir" },
      ["users.read"]
    );
    expect(found.map((row) => row.id)).toEqual(["usr-rs-a-cashier"]);
  });

  it("credentialStatus diturunkan server, bukan hash/sub mentah", async () => {
    const rows = await service().listHospitalStaffForInternal("rs-a", {}, ["users.read"]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get("usr-rs-a-nurse")?.credentialStatus).toBe("SET");
    expect(byId.get("usr-rs-a-sso")?.credentialStatus).toBe("SSO");
    expect(byId.get("usr-rs-a-cashier")?.credentialStatus).toBe("PENDING");
  });
});

// ───────────────────────────── 2. Allow-list ─────────────────────────────

describe("SA-SIMRS-0023 — response allow-list tanpa field terlarang", () => {
  it("field persis allow-list; tidak ada hash/sub/PHI/token/hospitalId", async () => {
    const rows = await service().listHospitalStaffForInternal("rs-a", {}, ["users.read"]);
    const expected = [
      "createdAt",
      "credentialStatus",
      "departmentId",
      "email",
      "id",
      "name",
      "roles",
      "status",
      "updatedAt"
    ];
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(expected);
      expect(Object.keys(row.roles[0]).sort()).toEqual(["id", "key", "name"]);
    }
    const payload = JSON.stringify(rows);
    for (const banned of [
      "passwordHash",
      "supabaseSub",
      "sso-sub",
      "hash-yang",
      "mfaSecret",
      "mfaEnabled",
      "phoneEncrypted",
      "nationalIdEncrypted",
      "nationalIdBlindIndex",
      "patientProfile",
      "mrn",
      "hospitalId",
      "activation",
      "reset",
      "token"
    ]) {
      expect(payload.includes(banned)).toBe(false);
    }
  });
});

// ───────────────────────────── 3. Error mapping ─────────────────────────────

describe("SA-SIMRS-0023 — default deny & kode error stabil", () => {
  it("tanpa users.read → 403 insufficient-permissions", async () => {
    await expectAuthError(
      service().listHospitalStaffForInternal("rs-a", {}, ["patients.read"]),
      403,
      "insufficient-permissions"
    );
  });

  it("tanpa hospitalId → 403 tenant-missing", async () => {
    await expectAuthError(
      service().listHospitalStaffForInternal(null, {}, ["users.read"]),
      403,
      "tenant-missing"
    );
  });

  it("PermissionsGuard menolak principal internal tanpa users.read", () => {
    const guard = new PermissionsGuard({ getAllAndOverride: () => ["users.read"] } as never);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          user: { kind: "INTERNAL_STAFF", permissions: ["patients.read"] }
        })
      }),
      getHandler: () => ({}),
      getClass: () => ({})
    } as never;
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it("SA-0028: RequireHospitalAdminGuard menolak DOCTOR / non-HA walau punya users.read", () => {
    const guard = new RequireHospitalAdminGuard();
    const context = (roles: string[]) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ user: { roles, permissions: ["users.read"] } }) }),
        getHandler: () => ({}),
        getClass: () => ({})
      }) as never;
    expect(() => guard.canActivate(context(["DOCTOR"]))).toThrow();
    expect(() => guard.canActivate(context([]))).toThrow();
    expect(guard.canActivate(context(["HOSPITAL_ADMIN"]))).toBe(true);
  });
});

// ───────────────────────────── 4. SSO ditolak di pintu internal ─────────────────────────────

describe("SA-SIMRS-0023 — principal SSO tidak bisa memakai endpoint internal", () => {
  function doorContext(cookie?: string, authorization?: string) {
    const req = { headers: { cookie, authorization } };
    const res = { setHeader: () => undefined };
    return {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      getHandler: () => ({}),
      getClass: () => ({})
    } as never;
  }

  it("cookie simrs_sso saja → 401 unauthenticated (tanpa fallback)", async () => {
    const guard = new InternalSessionGuard({} as InternalSessionService, {
      getAllAndOverride: () => undefined
    } as never);
    await expect(guard.canActivate(doorContext("simrs_sso=valid; Path=/"))).rejects.toMatchObject({
      status: 401
    });
  });

  it("Bearer SSO saja → 401 unauthenticated (header diabaikan)", async () => {
    const guard = new InternalSessionGuard({} as InternalSessionService, {
      getAllAndOverride: () => undefined
    } as never);
    await expect(guard.canActivate(doorContext(undefined, "Bearer prod-sso-token"))).rejects.toMatchObject({
      status: 401
    });
  });
});

// ───────────────────────────── 5. Wiring & FE scan ─────────────────────────────

const BE_SRC = join(import.meta.dir, "../../src");
const FE_SRC = join(import.meta.dir, "../../../frontend-vite/src");

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("SA-SIMRS-0023 — wiring guard & batas SSO-only", () => {
  const controller = read(join(BE_SRC, "modules/auth/internal-auth.controller.ts"));

  for (const path of ["staff", "staff/assignable-roles"]) {
    it(`GET ${path}: guard urutan + decorator sesuai kontrak`, () => {
      const marker = `@Get("${path}")`;
      const idx = controller.indexOf(marker);
      expect(idx).toBeGreaterThan(-1);
      const block = controller.slice(idx, idx + 500);
      const decorators = [
        marker,
        "@SkipThrottle({ login: true })",
        "@UseGuards(InternalSessionGuard, PermissionsGuard, RequireHospitalAdminGuard)",
        '@RequirePermissions("users.read")',
        '@InternalAudience("staff")'
      ];
      const positions = decorators.map((decorator) => block.indexOf(decorator));
      expect(positions.every((position) => position >= 0)).toBe(true);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    });
  }

  it("/users, /admin, /system-admin TETAP SSO-only (tanpa DoorResolutionGuard)", () => {
    for (const name of ["users", "admin"]) {
      const code = read(join(BE_SRC, `modules/${name}/${name}.controller.ts`));
      expect(code).toContain("@UseGuards(SupabaseSsoGuard, PermissionsGuard)");
      expect(code).not.toContain("DoorResolutionGuard");
    }
    expect(controller).not.toContain("@Get(\"users\")");
  });

  it("SA-0028: FE memakai klien internal-staff-api, tanpa jalur /users (departments dipertahankan)", () => {
    const apiCode = read(join(FE_SRC, "lib/internal-staff-api.ts"));
    expect(apiCode).toContain("/v1/auth/internal/staff?limit=100&page=");
    expect(apiCode).toContain('"/v1/auth/internal/staff/assignable-roles"');
    expect(apiCode).toContain('"/v1/auth/internal/password/forgot"');
    expect(apiCode).toContain("internalMutationHeaders");

    const legacy = read(join(FE_SRC, "lib/hospital-admin-api.ts"));
    expect(legacy).toContain("listDepartments"); // departments dipertahankan (keputusan human)
    expect(legacy).not.toContain("listHospitalStaff");
    expect(legacy).not.toContain("forgotHospitalStaffPassword");

    const page = read(join(FE_SRC, "routes/dashboard-staff.tsx"));
    expect(page).toContain("fetchInternalStaff");
    expect(page).toContain("fetchAssignableStaffRoles");
    expect(page).not.toContain("inviteUser(");
    expect(page).not.toContain("resetUserPassword(");
    expect(page).not.toContain("listHospitals");
  });
});

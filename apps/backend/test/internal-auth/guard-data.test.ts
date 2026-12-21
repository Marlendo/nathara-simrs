/**
 * DEV-0029 acceptance tests — pemasangan DoorResolutionGuard pada endpoint data.
 *
 * Runner: bun test apps/backend/test/internal-auth/guard-data.test.ts
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Fokus: (1) urutan guard per controller (scan sumber — tanpa import decorator
 * yang butuh tsconfig/runtime express), (2) route SSO-only tidak dilonggarkan,
 * (3) principal internal memakai permission RBAC lokal (bukan ["*"]),
 * (4) short-circuit HANYA ADMIN_SSO, (5) cookie silang ditolak (tanpa fallback).
 */

import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import { SSO_COOKIE_NAME } from "../../src/modules/auth/sso-session-cookie.util";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

const SRC = join(import.meta.dir, "../../src/modules");

function source(moduleName: string): string {
  return readFileSync(join(SRC, moduleName, `${moduleName}.controller.ts`), "utf8");
}

const OPERATIONAL = [
  "patients",
  "doctors",
  "medicines",
  "queues",
  "appointments",
  "billing",
  "visits",
  "departments",
  "hospitals",
  "laboratory",
  "radiology",
  "reports",
  "files",
  "audit-logs"
];

const SSO_ONLY = ["admin", "users", "roles", "backup", "system-settings", "permissions", "system-logs"];

// ───────────────────────────── 1. Wiring guard ─────────────────────────────

describe("DEV-0029 — controller operasional: DoorResolutionGuard → PermissionsGuard", () => {
  for (const name of OPERATIONAL) {
    const code = source(name);

    it(`${name}: urutan guard tepat [DoorResolutionGuard, PermissionsGuard]`, () => {
      expect(code).toContain("@UseGuards(DoorResolutionGuard, PermissionsGuard)");
      if (name === "hospitals") {
        // [Batch 2 / SA-SIMRS-0021 §2] Mutasi RS (POST/PATCH) sengaja DITAMBAH
        // method guard SupabaseSsoGuard — baca tetap DoorResolutionGuard untuk
        // admin RS internal. Guard kanonis/iss/aud tidak diubah.
        expect(code).toContain("@UseGuards(SupabaseSsoGuard)");
        expect(code).toContain('@RequirePermissions("hospitals.write")');
      } else {
        expect(code).not.toContain("@UseGuards(SupabaseSsoGuard");
        expect(code).not.toMatch(/import\s*\{\s*SupabaseSsoGuard\s*\}/);
      }
    });

    it(`${name}: audience internal eksplisit = staff`, () => {
      expect(code).toMatch(/@InternalAudience\(["']staff["']\)/);
    });
  }
});

describe("DEV-0029 — route SSO-only TIDAK dilonggarkan", () => {
  for (const name of SSO_ONLY) {
    const code = source(name);
    it(`${name}: tetap SupabaseSsoGuard (tanpa DoorResolutionGuard)`, () => {
      expect(code).toContain("@UseGuards(SupabaseSsoGuard, PermissionsGuard)");
      expect(code).not.toContain("DoorResolutionGuard");
    });
  }

  it("auth/me: guard SSO tetap di level method", () => {
    const code = source("auth");
    expect(code).toContain("@UseGuards(SupabaseSsoGuard)");
    expect(code).not.toContain("DoorResolutionGuard");
  });

  it("patients.read tetap punya requirement permission lokal", () => {
    expect(source("patients")).toContain('@RequirePermissions("patients.read")');
  });
});

describe("DEV-0029 — FE interceptor: 401 data tidak loop redirect", () => {
  const apiCode = readFileSync(
    join(import.meta.dir, "../../../frontend-vite/src/lib/api.ts"),
    "utf8"
  );
  const branch401 = apiCode.slice(apiCode.indexOf("if (status === 401)"), apiCode.indexOf("if (status === 403)"));

  it("401 data memanggil probe pintu internal SEBELUM redirectToLogin", () => {
    const probeAt = branch401.indexOf("hasValidInternalDoor()");
    const redirectAt = branch401.indexOf("redirectToLogin(");
    expect(probeAt).toBeGreaterThan(-1);
    expect(redirectAt).toBeGreaterThan(-1);
    expect(probeAt).toBeLessThan(redirectAt);
  });

  it("probe memakai fetch native ke /v1/auth/internal/me + credentials include", () => {
    expect(apiCode).toContain('fetch("/v1/auth/internal/me"');
    expect(apiCode).toContain('credentials: "include"');
    // SA-0025: konstanta dimutakhirkan (dulu SESSION_PROBE_PATHS) — makna sama.
    expect(apiCode).toMatch(/INTERNAL_SELF_PROBE_PATH[^\n]*\/auth\/internal\/me/);
  });

  it("401 dari probe sesi sendiri tidak memicu probe lanjutan", () => {
    // SA-0025: identifier dimutakhirkan (dulu isSessionProbe) — makna sama.
    expect(branch401).toContain("!isInternalSelfProbe");
  });

  it("403 data TETAP tidak redirect (ErrorState inline)", () => {
    expect(apiCode).toContain("// 403 = izin data");
    expect(apiCode).not.toMatch(/if \(status === 403\)[\s\S]{0,240}redirectToLogin/);
  });
});

// ───────────────────────────── 2. Principal internal ─────────────────────────────

type FakeUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  supabaseSub: string | null;
  lockedUntil: Date | null;
};

type Grant = { key: string; perms: string[] };

function fakePrisma(user: FakeUser, grants: Grant[]): PrismaService {
  return {
    user: { findUnique: async () => ({ ...user }) },
    userRole: {
      findMany: async () =>
        grants.map((g) => ({
          role: { key: g.key, permissions: g.perms.map((p) => ({ permission: { key: p } })) }
        }))
    },
    patient: { findUnique: async () => null }
  } as unknown as PrismaService;
}

function internalSessionService(user: FakeUser, grants: Grant[]): InternalSessionService {
  return new InternalSessionService(
    fakePrisma(user, grants),
    { get: (_k: string, d?: unknown) => d } as unknown as ConfigService
  );
}

const HOSPITAL_ADMIN_GRANTS: Grant[] = [
  {
    key: "HOSPITAL_ADMIN",
    perms: ["patients.read", "patients.write", "queues.read", "billing.read", "medicines.read"]
  }
];

const session = {
  id: "sess-test",
  userId: "usr-test",
  refreshToken: "hash",
  expiresAt: new Date(Date.now() + 60_000),
  absoluteExpiresAt: new Date(Date.now() + 3_600_000),
  lastUsedAt: new Date(),
  revokedAt: null
};

describe("DEV-0029 — principal internal = RBAC lokal, TANPA wildcard", () => {
  it("HOSPITAL_ADMIN: permission eksplisit dari RolePermission, bukan ['*']", async () => {
    const user: FakeUser = {
      id: "usr-test",
      email: "staff@example.invalid",
      name: "Staf Uji",
      status: "ACTIVE",
      hospitalId: "hospital-A",
      departmentId: null,
      supabaseSub: null,
      lockedUntil: null
    };
    const principal = await internalSessionService(user, HOSPITAL_ADMIN_GRANTS).loadPrincipal(session, "staff");
    expect(principal.kind).toBe("INTERNAL_STAFF");
    expect(principal.permissions).toContain("patients.read");
    expect(principal.permissions).not.toContain("*");
    expect((principal as Record<string, unknown>).principalKind).toBeUndefined();
    expect((principal as Record<string, unknown>).role).toBeUndefined();
    expect((principal as Record<string, unknown>).scope).toBeUndefined();
    expect((principal as Record<string, unknown>).sso).toBeUndefined();
    expect(principal.hospitalId).toBe("hospital-A");
  });
});

// ───────────────────────────── 3. PermissionsGuard ─────────────────────────────

function guardWith(required: string[]): PermissionsGuard {
  return new PermissionsGuard({ getAllAndOverride: () => required } as never);
}

function permissionContext(user: unknown) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => ({}),
    getClass: () => ({})
  } as never;
}

describe("DEV-0029 — short-circuit HANYA ADMIN_SSO", () => {
  it("ADMIN_SSO/admin/SIMRS lolos walau permissions kosong", () => {
    const user = { principalKind: "ADMIN_SSO", role: "admin", scope: "SIMRS", permissions: [] };
    expect(guardWith(["patients.read"]).canActivate(permissionContext(user))).toBe(true);
  });

  it("internal HOSPITAL_ADMIN lolos via permission lokal", () => {
    const user = {
      kind: "INTERNAL_STAFF",
      roles: ["HOSPITAL_ADMIN"],
      permissions: ["patients.read", "billing.read"]
    };
    expect(guardWith(["patients.read"]).canActivate(permissionContext(user))).toBe(true);
  });

  it("internal tanpa permission → 403", () => {
    const user = { kind: "INTERNAL_STAFF", roles: ["CASHIER"], permissions: ["billing.read"] };
    expect(() => guardWith(["patients.read"]).canActivate(permissionContext(user))).toThrow(ForbiddenException);
  });

  it("internal dengan roles=['SYSTEM_ADMIN'] TETAP 403 (tanpa principalKind)", () => {
    const user = { kind: "INTERNAL_STAFF", roles: ["SYSTEM_ADMIN"], permissions: ["billing.read"] };
    expect(() => guardWith(["patients.read"]).canActivate(permissionContext(user))).toThrow(ForbiddenException);
  });

  it("internal dengan permissions=['*'] juga TIDAK short-circuit → 403", () => {
    const user = { kind: "INTERNAL_STAFF", roles: ["HOSPITAL_ADMIN"], permissions: ["*"] };
    expect(() => guardWith(["patients.read"]).canActivate(permissionContext(user))).toThrow(ForbiddenException);
  });
});

// ───────────────────────────── 4. Cookie silang ─────────────────────────────

function doorContext(cookie: string | undefined) {
  const req = { headers: { cookie } };
  const res = { setHeader: () => undefined };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => ({}),
    getClass: () => ({})
  } as never;
}

describe("DEV-0029 — R3/R4: cookie silang ditolak, tanpa fallback", () => {
  it("simrs_sso invalid + simrs_staff valid → 401 (tidak jatuh ke internal)", async () => {
    const sso = { canActivate: async () => { throw new UnauthorizedException("SSO invalid"); } };
    const internal = { canActivate: async () => true };
    const door = new DoorResolutionGuard(sso as never, internal as never);
    await expect(
      door.canActivate(doorContext(`${SSO_COOKIE_NAME}=invalid; simrs_staff=valid`))
    ).rejects.toMatchObject({ status: 401 });
  });

  it("simrs_sso valid + simrs_staff valid → SSO deterministik menang", async () => {
    let called = "none";
    const sso = { canActivate: async () => { called = "sso"; return true; } };
    const internal = { canActivate: async () => { called = "internal"; return true; } };
    const door = new DoorResolutionGuard(sso as never, internal as never);
    expect(await door.canActivate(doorContext(`${SSO_COOKIE_NAME}=v1.x; simrs_staff=valid`))).toBe(true);
    expect(called).toBe("sso");
  });

  it("tanpa penanda pintu → 401 default deny", async () => {
    const sso = { canActivate: async () => true };
    const internal = { canActivate: async () => true };
    const door = new DoorResolutionGuard(sso as never, internal as never);
    await expect(door.canActivate(doorContext(undefined))).rejects.toMatchObject({ status: 401 });
  });
});

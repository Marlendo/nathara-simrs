/**
 * DEV-SIMRS-0065 — filter dokter berdepartemen di modal Janji Temu / Kunjungan / Antrean.
 * Runner: bun test test/uat28/doctor_department_filter.test.ts (dari apps/backend)
 *
 * Rantai yang diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → DoctorsController.list
 *     → DoctorsService.list (L1 + carve-out R1 dokter departmentId=NULL)
 * Metadata decorator @RequirePermissions / @CurrentUser diambil dari
 * DoctorsController asli. Prisma & guard SSO/sesi di-fake in-memory
 * (ZERO DB / ZERO JWKS network / ZERO secret / ZERO PII).
 */

import "reflect-metadata";

import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { INTERNAL_STAFF_COOKIE } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { DoctorsController } from "../../src/modules/doctors/doctors.controller";
import { DoctorsService } from "../../src/modules/doctors/doctors.service";

const H_A = "rs-ns-simulasi";
const H_B = "rs-lain";
const DEPT_IGD_A = "dept-igd-a";
const DEPT_KEP_A = "dept-kep-a";
const DEPT_UMUM_B = "dept-umum-b";

const DOCTORS = [
  { id: "d-igd-a", code: "DR001", name: "Dokter IGD A", specialty: "IGD", departmentId: DEPT_IGD_A },
  { id: "d-kep-a", code: "DR002", name: "Dokter KEP A", specialty: "Keperawatan", departmentId: DEPT_KEP_A },
  { id: "d-null-1", code: "DR003", name: "Dokter Tanpa Departemen 1", specialty: "UMUM", departmentId: null },
  { id: "d-null-2", code: "DR004", name: "Dokter Tanpa Departemen 2", specialty: "IGD", departmentId: null },
  { id: "d-umum-b", code: "DR005", name: "Dokter RS Lain", specialty: "UMUM", departmentId: DEPT_UMUM_B }
];

const DEPARTMENTS = [
  { id: DEPT_IGD_A, hospitalId: H_A },
  { id: DEPT_KEP_A, hospitalId: H_A },
  { id: DEPT_UMUM_B, hospitalId: H_B }
];

const reflector = new Reflector();

function staffActor(over: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: "staff-sub",
    principalKind: "INTERNAL_STAFF",
    localUserId: "staff-local",
    email: "staff@example.local",
    roles: ["RECEPTIONIST"],
    permissions: ["doctors.read"],
    hospitalId: H_A,
    ...over
  };
}

const ADMIN_SSO: JwtPayload = {
  sub: "sso-admin-sub",
  principalKind: "ADMIN_SSO",
  localUserId: "sso-admin-local",
  email: "admin@example.local",
  role: "admin",
  scope: "SIMRS",
  roles: [],
  permissions: ["*"]
};

function matchesWhere(row: (typeof DOCTORS)[number], where: any): boolean {
  if (!where) return true;
  if (Array.isArray(where.AND)) {
    if (!where.AND.every((clause: any) => matchesWhere(row, clause))) return false;
  }
  if (Array.isArray(where.OR)) {
    if (!where.OR.some((clause: any) => matchesWhere(row, clause))) return false;
  }
  if ("departmentId" in where && row.departmentId !== where.departmentId) return false;
  for (const field of ["name", "code", "specialty"] as const) {
    const cond = where[field];
    if (cond && typeof cond.contains === "string") {
      const needle = cond.contains.toLowerCase();
      if (!row[field].toLowerCase().includes(needle)) return false;
    }
  }
  return true;
}

function makeContext(
  headers: Record<string, string | undefined>
): { context: ExecutionContext; req: Record<string, any> } {
  const req: Record<string, any> = { headers, method: "GET", user: undefined, internalSession: undefined };
  const res = { headers: {} as Record<string, string>, setHeader() {}, append() {} };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
    getClass: () => DoctorsController,
    getHandler: () => DoctorsController.prototype.list,
    getType: () => "http",
    getArgs: () => [req, res],
    getArgByIndex: (i: number) => [req, res][i]
  } as unknown as ExecutionContext;
  return { context, req };
}

function makeDoorGuard(principal: JwtPayload): DoorResolutionGuard {
  const session = {
    id: "sess-test",
    userId: principal.localUserId,
    expiresAt: new Date(Date.now() + 3_600_000),
    absoluteExpiresAt: null,
    lastUsedAt: null,
    revokedAt: null
  };
  const internal = new InternalSessionGuard(
    {
      findByToken: async (token: string) => (token === "valid-staff-token" ? session : null),
      assertUsable: () => undefined,
      loadPrincipal: async (_s: unknown, audience: string) => {
        if (audience !== "staff") throw new Error(`unexpected audience: ${audience}`);
        return principal;
      },
      touch: async (s: unknown) => s
    } as never,
    reflector
  );
  const sso = {
    canActivate: async (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest<{ user?: JwtPayload; headers: Record<string, string | undefined> }>();
      if (req.headers.authorization === "Bearer sso-admin-test") {
        req.user = ADMIN_SSO;
        return true;
      }
      throw new UnauthorizedException("SSO invalid");
    }
  };
  return new DoorResolutionGuard(sso as never, internal);
}

function makeHarness() {
  const prisma = {
    department: {
      findFirst: async ({ where }: any) =>
        DEPARTMENTS.find((d) => d.id === where.id && d.hospitalId === where.hospitalId) ?? null
    },
    doctor: {
      count: async ({ where }: any) => DOCTORS.filter((r) => matchesWhere(r, where)).length,
      findMany: async ({ where, skip, take }: any) =>
        DOCTORS.filter((r) => matchesWhere(r, where)).slice(skip ?? 0, (skip ?? 0) + (take ?? 100))
    }
  };
  const service = new DoctorsService(prisma as any, {} as any);
  const controller = new DoctorsController(service);
  const permissions = new PermissionsGuard(reflector);

  return {
    async run(query: { page?: number; limit?: number; departmentId?: string; q?: string }, headers: Record<string, string | undefined>, principal: JwtPayload = staffActor()) {
      const { context, req } = makeContext(headers);
      const door = makeDoorGuard(principal);
      await door.canActivate(context);
      permissions.canActivate(context);
      const result = await controller.list(req.user as JwtPayload, query);
      return result;
    }
  };
}

const STAFF_HEADERS = { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` };
const SSO_HEADERS = { authorization: "Bearer sso-admin-test" };

describe("DEV-SIMRS-0065 — GET /v1/doctors?departmentId= (carve-out R1, L1 utuh)", () => {
  it("internal + departemen IGD RS sesi: memuat dokter IGD + dokter departmentId NULL, tidak memuat dokter departemen lain", async () => {
    const h = makeHarness();
    const result = await h.run({ page: 1, limit: 100, departmentId: DEPT_IGD_A }, STAFF_HEADERS);
    const ids = result.data.map((d) => d.id);
    expect(ids).toContain("d-igd-a");
    expect(ids).toContain("d-null-1");
    expect(ids).toContain("d-null-2");
    expect(ids).not.toContain("d-kep-a");
    expect(ids).not.toContain("d-umum-b");
    expect(result.meta.total).toBe(3);
  });

  it("internal + departmentId + q: kedua filter terkombinasi (tanpa tabrakan OR)", async () => {
    const h = makeHarness();
    const result = await h.run({ page: 1, limit: 100, departmentId: DEPT_IGD_A, q: "DR004" }, STAFF_HEADERS);
    expect(result.data.map((d) => d.id)).toEqual(["d-null-2"]);
  });

  it("internal tanpa departmentId: tetap semua dokter master (perilaku existing)", async () => {
    const h = makeHarness();
    const result = await h.run({ page: 1, limit: 100 }, STAFF_HEADERS);
    expect(result.meta.total).toBe(DOCTORS.length);
  });

  it("internal + departemen RS lain: tetap 404 (L1 tidak dilonggarkan)", async () => {
    const h = makeHarness();
    await expect(h.run({ page: 1, limit: 100, departmentId: DEPT_UMUM_B }, STAFF_HEADERS)).rejects.toMatchObject({
      status: 404,
      message: "Department not found"
    });
  });

  it("ADMIN_SSO + departmentId: perilaku list lama tidak berubah (exact match, tanpa dokter NULL)", async () => {
    const h = makeHarness();
    const result = await h.run({ page: 1, limit: 100, departmentId: DEPT_IGD_A }, SSO_HEADERS);
    expect(result.data.map((d) => d.id)).toEqual(["d-igd-a"]);
    const other = await h.run({ page: 1, limit: 100, departmentId: DEPT_UMUM_B }, SSO_HEADERS);
    expect(other.data.map((d) => d.id)).toEqual(["d-umum-b"]);
  });

  it("tanpa sesi → 401; internal tanpa doctors.read → 403", async () => {
    const h = makeHarness();
    await expect(h.run({ page: 1, limit: 100, departmentId: DEPT_IGD_A }, {})).rejects.toMatchObject({
      status: 401
    });
    await expect(
      h.run({ page: 1, limit: 100, departmentId: DEPT_IGD_A }, STAFF_HEADERS, staffActor({ permissions: [] }))
    ).rejects.toMatchObject({ status: 403 });
  });
});

/**
 * DEV-SIMRS-0061 — regresi bug 2026-12-29 "Doctor not found" di modal Tambah Antrean.
 * Runner: bun test test/uat28/queue_doctor_not_found.test.ts (dari apps/backend)
 *
 * Rantai yang diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → QueuesController.create
 *     → QueuesService.create → resolveDoctorDepartmentId / resolveDepartmentId
 * Metadata decorator @RequirePermissions / @CurrentUser / @ActorId diambil dari
 * QueuesController asli. Prisma & SupabaseSsoGuard di-fake in-memory
 * (ZERO DB / ZERO JWKS network / ZERO secret / ZERO PII).
 */

import "reflect-metadata";

import { ExecutionContext, ForbiddenException, HttpException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { INTERNAL_STAFF_COOKIE } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { QueuesController } from "../../src/modules/queues/queues.controller";
import { QueuesService } from "../../src/modules/queues/queues.service";

const H_A = "rs-ns-simulasi";
const H_B = "rs-lain";
const DEPT_A = "dept-umum-a";
const DEPT_B = "dept-umum-b";
const PATIENT_ARS0002 = "pat-ars0002";
const DOCTOR_DR0003 = "clxdoctor0000000000000003";
const DOCTOR_A_DEPT = "clxdoctor000000000000000a";
const DOCTOR_B_DEPT = "clxdoctor000000000000000b";
const DOCTOR_B_UNASSIGNED = "clxdoctor000000000000000u";
const SCREENSHOT_DATE = "2026-12-30";

const reflector = new Reflector();

function staffActor(over: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: "staff-sub",
    principalKind: "INTERNAL_STAFF",
    localUserId: "staff-local",
    email: "staff@example.local",
    roles: ["RECEPTIONIST"],
    permissions: ["queues.read", "queues.write", "patients.read"],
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

function makeContext(headers: Record<string, string | undefined>): {
  context: ExecutionContext;
  req: Record<string, any>;
} {
  const req: Record<string, any> = { headers, method: "POST", user: undefined, internalSession: undefined };
  const res = { headers: {} as Record<string, string>, setHeader() {}, append() {} };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
    getClass: () => QueuesController,
    getHandler: () => QueuesController.prototype.create,
    getType: () => "http",
    getArgs: () => [req, res],
    getArgByIndex: (i: number) => [req, res][i]
  } as unknown as ExecutionContext;
  return { context, req };
}

function makeInternalGuard(principal: JwtPayload): InternalSessionGuard {
  const session = {
    id: "sess-test",
    userId: principal.localUserId,
    expiresAt: new Date(Date.now() + 3_600_000),
    absoluteExpiresAt: null,
    lastUsedAt: null,
    revokedAt: null
  };
  return new InternalSessionGuard({
    findByToken: async (token: string) => (token === "valid-staff-token" ? session : null),
    assertUsable: () => undefined,
    loadPrincipal: async (_s: unknown, audience: string) => {
      if (audience !== "staff") throw new Error(`unexpected audience: ${audience}`);
      return principal;
    },
    touch: async (s: unknown) => s
  } as never, reflector);
}

function makeSsoDouble() {
  return {
    canActivate: async (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest<{ user?: JwtPayload; headers: Record<string, string | undefined> }>();
      if (req.headers.authorization === "Bearer sso-admin-test") {
        req.user = ADMIN_SSO;
        return true;
      }
      throw new UnauthorizedException("SSO invalid");
    }
  };
}

function matchesNot(value: string, cond: any): boolean {
  if (cond === undefined) return true;
  if (typeof cond === "string") return value === cond;
  if (cond && typeof cond === "object" && "not" in cond) return value !== cond.not;
  return true;
}

function makeFixture() {
  const patients = [
    { id: PATIENT_ARS0002, mrn: "ARS0002", hospitalId: H_A },
    { id: "pat-h-b", mrn: "ARS9999", hospitalId: H_B }
  ];
  const departments = [
    { id: DEPT_A, code: "UMUM", hospitalId: H_A },
    { id: "dept-poli-a", code: "POLI2", hospitalId: H_A },
    { id: DEPT_B, code: "UMUM", hospitalId: H_B }
  ];
  // Kondisi DB sentral 2026-12-29: seluruh dokter memiliki departmentId = NULL
  // (DoctorsService.create tidak menetapkan departemen), ditambah dokter berdepartemen
  // untuk menguji F-02 lintas RS.
  const doctors = [
    { id: DOCTOR_DR0003, code: "DR0003", departmentId: null as string | null },
    { id: DOCTOR_A_DEPT, code: "DR010", departmentId: DEPT_A as string | null },
    { id: DOCTOR_B_DEPT, code: "DR011", departmentId: DEPT_B as string | null },
    { id: DOCTOR_B_UNASSIGNED, code: "DR012", departmentId: null as string | null }
  ];
  const appointments = [
    // 00:40 WIB 2026-12-30 = 2026-12-29T17:40:00Z (chip jadwal di screenshot)
    { id: "appt-dr0003", doctorId: DOCTOR_DR0003, hospitalId: H_A, scheduledAt: new Date("2026-12-29T17:40:00Z") },
    // Jejak historis dokter tanpa departemen yang berasal dari RS lain
    { id: "appt-h-b", doctorId: DOCTOR_B_UNASSIGNED, hospitalId: H_B, scheduledAt: new Date("2026-12-29T02:00:00Z") }
  ];
  const visits: Array<{ id: string; doctorId: string; hospitalId: string }> = [];
  const rows: Array<Record<string, any>> = [];
  let seq = 0;
  const audit: Array<Record<string, any>> = [];
  const includeRow = (row: any) => ({
    ...row,
    patient: patients.find((p) => p.id === row.patientId) ?? null,
    doctor: doctors.find((d) => d.id === row.doctorId) ?? null,
    department: departments.find((d) => d.id === row.departmentId) ?? null
  });

  const queueEntry = {
    findFirst: async ({ where }: any) => {
      if (where.id) {
        const r = rows.find((x) => x.id === where.id);
        return r && (!where.hospitalId || r.hospitalId === where.hospitalId) ? includeRow(r) : null;
      }
      return rows.find((r) => matchesNot(r.hospitalId, where.hospitalId) && (!where.doctorId || r.doctorId === where.doctorId)) ?? null;
    },
    aggregate: async ({ where }: any) => {
      const matching = rows.filter((r) => r.hospitalId === where.hospitalId && r.date >= where.date.gte && r.date < where.date.lt);
      return { _max: { number: matching.length ? Math.max(...matching.map((m) => m.number)) : null } };
    },
    create: async ({ data }: any) => {
      const row = { id: `q-${++seq}`, status: "WAITING", ...data };
      rows.push(row);
      return row;
    }
  };

  const prisma = {
    patient: {
      findFirst: async ({ where }: any) =>
        patients.find((p) => p.id === where.id && p.hospitalId === where.hospitalId) ?? null
    },
    doctor: {
      findFirst: async ({ where }: any) => {
        const doc = doctors.find((d) => d.id === where.id);
        if (!doc) return null;
        if (!where.department?.hospitalId) return doc;
        const dept = departments.find((d) => d.id === doc.departmentId);
        return dept?.hospitalId === where.department.hospitalId ? doc : null;
      }
    },
    department: {
      findFirst: async ({ where }: any) =>
        departments.find((d) =>
          (!where.id || d.id === where.id) &&
          (!where.hospitalId || d.hospitalId === where.hospitalId) &&
          (!where.code || d.code === where.code)
        ) ?? null
    },
    appointment: {
      findFirst: async ({ where }: any) =>
        appointments.find((a) => a.doctorId === where.doctorId && matchesNot(a.hospitalId, where.hospitalId)) ?? null
    },
    visit: {
      findFirst: async ({ where }: any) =>
        visits.find((v) => v.doctorId === where.doctorId && matchesNot(v.hospitalId, where.hospitalId)) ?? null
    },
    queueEntry,
    $transaction: async (fn: any) => fn({
      $executeRaw: async () => 0,
      queueEntry
    })
  };

  const context = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => DEPT_A };
  const service = new QueuesService(prisma as any, { create: async (args: any) => { audit.push(args); } } as any, context as any);
  const controller = new QueuesController(service);
  return { controller, service, rows, audit };
}

async function runCreate(
  fixture: ReturnType<typeof makeFixture>,
  headers: Record<string, string | undefined>,
  actor: JwtPayload,
  input: { patientId: string; doctorId?: string; departmentId?: string; date: string }
) {
  const { controller } = fixture;
  const { context, req } = makeContext(headers);
  const door = new DoorResolutionGuard(makeSsoDouble() as never, makeInternalGuard(actor));
  const permissions = new PermissionsGuard(reflector);

  await door.canActivate(context);
  await permissions.canActivate(context);
  // Metadata @RequirePermissions diambil dari controller produksi asli
  expect(reflector.get("permissions", QueuesController.prototype.create)).toEqual(["queues.write"]);
  const actorId = req.user?.localUserId;
  expect(actorId).toBeTruthy();
  return controller.create(actorId, req.user, input);
}

function statusOf(error: unknown): number {
  return error instanceof HttpException ? error.getStatus() : 500;
}

describe("DEV-0061 — antrean Tambah Antrean: dokter tanpa departemen & F-02 lintas RS", () => {
  it("kasus persis screenshot: DR0003 (departmentId null), tujuan otomatis, ARS0002, 2026-12-30 → sukses & terikat RS sesi", async () => {
    const f = makeFixture();
    const res = await runCreate(
      f,
      { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
      staffActor({ permissions: ["queues.read", "queues.write", "patients.read"] }),
      { patientId: PATIENT_ARS0002, doctorId: DOCTOR_DR0003, date: SCREENSHOT_DATE }
    );
    expect(res.hospitalId).toBe(H_A);
    expect(res.doctorId).toBe(DOCTOR_DR0003);
    expect(res.departmentId).toBe(DEPT_A);
    expect(res.number).toBe(1);
    expect(f.audit).toHaveLength(1);
  });

  it("dokter valid berdepartemen di RS sesi → sukses dengan departemen dokter", async () => {
    const f = makeFixture();
    const res = await runCreate(
      f,
      { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
      staffActor(),
      { patientId: PATIENT_ARS0002, doctorId: DOCTOR_A_DEPT, departmentId: "dept-poli-a", date: SCREENSHOT_DATE }
    );
    expect(res.departmentId).toBe("dept-poli-a");
    expect(f.rows).toHaveLength(1);
  });

  it("F-02: dokter berdepartemen RS lain → 404 dengan pesan jelas", async () => {
    const f = makeFixture();
    try {
      await runCreate(
        f,
        { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
        staffActor(),
        { patientId: PATIENT_ARS0002, doctorId: DOCTOR_B_DEPT, date: SCREENSHOT_DATE }
      );
      throw new Error("expected 404");
    } catch (error) {
      expect(statusOf(error)).toBe(404);
      expect((error as HttpException).message).toContain("Doctor not found");
      expect((error as HttpException).message).toContain("RS lain");
    }
    expect(f.rows).toHaveLength(0);
  });

  it("F-02: dokter tanpa departemen yang punya jejak appointment RS lain → 404", async () => {
    const f = makeFixture();
    try {
      await runCreate(
        f,
        { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
        staffActor(),
        { patientId: PATIENT_ARS0002, doctorId: DOCTOR_B_UNASSIGNED, date: SCREENSHOT_DATE }
      );
      throw new Error("expected 404");
    } catch (error) {
      expect(statusOf(error)).toBe(404);
      expect((error as HttpException).message).toContain("RS lain");
    }
    expect(f.rows).toHaveLength(0);
  });

  it("F-02: pasien atau departemen RS lain tetap 404", async () => {
    const f = makeFixture();
    for (const input of [
      { patientId: "pat-h-b", doctorId: DOCTOR_DR0003, date: SCREENSHOT_DATE },
      { patientId: PATIENT_ARS0002, doctorId: DOCTOR_DR0003, departmentId: DEPT_B, date: SCREENSHOT_DATE }
    ]) {
      try {
        await runCreate(f, { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` }, staffActor(), input);
        throw new Error("expected 404");
      } catch (error) {
        expect(statusOf(error)).toBe(404);
      }
    }
  });

  it("principal internal tanpa hospitalId → 403 tenant; tanpa queues.write → 403 guard", async () => {
    const f = makeFixture();
    try {
      await runCreate(
        f,
        { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
        staffActor({ hospitalId: undefined }),
        { patientId: PATIENT_ARS0002, doctorId: DOCTOR_DR0003, date: SCREENSHOT_DATE }
      );
      throw new Error("expected 403");
    } catch (error) {
      expect(statusOf(error)).toBe(403);
      expect(error).toBeInstanceOf(ForbiddenException);
    }
    try {
      await runCreate(
        f,
        { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
        staffActor({ permissions: ["queues.read"] }),
        { patientId: PATIENT_ARS0002, doctorId: DOCTOR_DR0003, date: SCREENSHOT_DATE }
      );
      throw new Error("expected 403");
    } catch (error) {
      expect(statusOf(error)).toBe(403);
    }
  });

  it("ADMIN_SSO (lintas RS): dokter RS lain tetap 404, DR0003 terikat RS default sesi", async () => {
    const f = makeFixture();
    try {
      await runCreate(
        f,
        { authorization: "Bearer sso-admin-test" },
        ADMIN_SSO,
        { patientId: PATIENT_ARS0002, doctorId: DOCTOR_B_DEPT, date: SCREENSHOT_DATE }
      );
      throw new Error("expected 404");
    } catch (error) {
      expect(statusOf(error)).toBe(404);
    }
    const res = await runCreate(
      f,
      { authorization: "Bearer sso-admin-test" },
      ADMIN_SSO,
      { patientId: PATIENT_ARS0002, doctorId: DOCTOR_DR0003, date: SCREENSHOT_DATE }
    );
    expect(res.hospitalId).toBe(H_A);
    expect(res.departmentId).toBe(DEPT_A);
  });
});

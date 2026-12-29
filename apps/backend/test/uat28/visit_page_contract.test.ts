/**
 * DEV-SIMRS-0062 — restorasi halaman Kunjungan (SA-SIMRS-0033, acceptance A1–A14).
 * Runner: bun test test/uat28/visit_page_contract.test.ts (dari apps/backend)
 *
 * Rantai yang diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → ClinicalAccessInterceptor
 *     → ClinicalAccessService.authorize → VisitsController / PathwaysController
 *       → VisitsService → VisitClosureService / MedicalRecordsService
 * Parameter controller di-resolve dari metadata decorator Nest asli
 * (ROUTE_ARGS_METADATA: @CurrentUser / @ActorId / @Param / @Query / @Body),
 * sehingga kelalaian meneruskan actor objek penuh langsung terbongkar.
 * Prisma & SupabaseSsoGuard di-fake in-memory (ZERO DB / ZERO JWKS / ZERO secret / ZERO PII).
 */

import "reflect-metadata";

import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
import { ExecutionContext, ForbiddenException, HttpException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { of } from "rxjs";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { INTERNAL_STAFF_COOKIE } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { BillingController } from "../../src/modules/billing/billing.controller";
import { BillingService } from "../../src/modules/billing/billing.service";
import { ClinicalAccessInterceptor, routeKey } from "../../src/modules/clinical-access/clinical-access.interceptor";
import { ClinicalAccessService } from "../../src/modules/clinical-access/clinical-access.service";
import {
  CLINICAL_CONTROLLERS,
  CLINICAL_ROLE_MATRIX,
  findMatrixRow
} from "../../src/modules/clinical-access/clinical-role-matrix";
import { MedicalRecordsService } from "../../src/modules/medical-records/medical-records.service";
import { PathwaysController } from "../../src/modules/pathways/pathways.controller";
import { VisitClosureService } from "../../src/modules/visit-closure/visit-closure.service";
import { VisitsController } from "../../src/modules/visits/visits.controller";
import { VisitsService } from "../../src/modules/visits/visits.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

const H_A = "rs-a";
const H_B = "rs-b";
const DEPT_UMUM_A = "dept-umum-a";
const DEPT_UMUM_B = "dept-umum-b";
const DEPT_POLI_B = "dept-poli-b";
const PAT_A = "pat-a";
const PAT_B = "pat-b";
const DOC_NULL = "doc-null"; // departmentId NULL, tanpa jejak RS lain (kasus 0061)
const DOC_A = "doc-a"; // departmentId = DEPT_UMUM_A
const DOC_B = "doc-b"; // departmentId = DEPT_POLI_B
const DOC_NULL_B = "doc-null-b"; // departmentId NULL, berjejak appointment RS B
const APPT_A = "appt-a";
const APPT_B = "appt-b";
const APPT_MISMATCH = "appt-mismatch";
const V_A = "v-a";
const V_B = "v-b";
const V_A_READY = "v-a-ready";

const reflector = new Reflector();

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

function staffActor(role: string, over: Partial<JwtPayload> = {}): JwtPayload {
  const permissions: Record<string, string[]> = {
    DOCTOR: ["visits.read", "visits.write", "patients.read", "doctors.read", "billing.read", "medical-records.finalize"],
    NURSE: ["visits.read", "visits.write", "patients.read", "doctors.read", "billing.read"],
    HOSPITAL_ADMIN: ["visits.read", "patients.read", "doctors.read", "billing.read"],
    RECEPTIONIST: ["visits.read", "patients.read", "doctors.read"],
    CASHIER: ["billing.read", "billing.write", "billing.approve", "patients.read", "reports.read"],
    PATIENT: ["visits.read"]
  };
  return {
    sub: `sub-${role.toLowerCase()}`,
    principalKind: "INTERNAL_STAFF",
    localUserId: `local-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@example.local`,
    roles: [role],
    permissions: permissions[role] ?? [],
    hospitalId: H_A,
    ...over
  };
}

function statusOf(error: unknown): number {
  return error instanceof HttpException ? error.getStatus() : 500;
}

function notNullMatch(value: unknown, cond: any): boolean {
  if (cond === undefined) return true;
  if (cond === null) return value === null || value === undefined;
  if (cond && typeof cond === "object" && "not" in cond) return cond.not === null ? value !== null && value !== undefined : value !== cond.not;
  return value === cond;
}

function makeContext(
  controllerClass: Function,
  handler: Function,
  headers: Record<string, string | undefined>,
  method = "GET"
): { context: ExecutionContext; req: Record<string, any> } {
  const req: Record<string, any> = { headers, method, user: undefined, internalSession: undefined };
  const res = {
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    append(k: string, v: string) { this.headers[k] = v; }
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
    getClass: () => controllerClass,
    getHandler: () => handler,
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

/** Resolver decorator produksi: @CurrentUser / @ActorId / @Param / @Query / @Body. */
function resolveHandlerArgs(
  controllerClass: Function,
  handler: Function,
  ctx: ExecutionContext,
  input: { params?: Record<string, string>; query?: Record<string, any>; body?: Record<string, any> }
): unknown[] {
  const meta: Record<string, any> = Reflect.getMetadata(ROUTE_ARGS_METADATA, controllerClass, handler.name) ?? {};
  const args: unknown[] = [];
  for (const [key, entry] of Object.entries(meta)) {
    if (entry.factory) {
      args[entry.index] = entry.factory(entry.data, ctx);
      continue;
    }
    const paramtype = Number(key.split(":")[0]);
    if (paramtype === RouteParamtypes.PARAM) args[entry.index] = input.params?.[entry.data];
    else if (paramtype === RouteParamtypes.QUERY) args[entry.index] = input.query ?? {};
    else if (paramtype === RouteParamtypes.BODY) args[entry.index] = input.body ?? {};
    else throw new Error(`Unhandled paramtype ${paramtype} in ${controllerClass.name}.${handler.name}`);
  }
  return args;
}

function makeFixture() {
  const state = {
    patients: [
      { id: PAT_A, mrn: "MRN-A1", name: "Pasien A", hospitalId: H_A },
      { id: PAT_B, mrn: "MRN-B1", name: "Pasien B", hospitalId: H_B }
    ],
    doctors: [
      { id: DOC_NULL, code: "DR-NULL", name: "Dokter Tanpa Departemen", departmentId: null as string | null },
      { id: DOC_A, code: "DR-A", name: "Dokter A", departmentId: DEPT_UMUM_A as string | null },
      { id: DOC_B, code: "DR-B", name: "Dokter B", departmentId: DEPT_POLI_B as string | null },
      { id: DOC_NULL_B, code: "DR-NULL-B", name: "Dokter Jejak B", departmentId: null as string | null }
    ],
    departments: [
      { id: DEPT_UMUM_A, code: "UMUM", name: "UMUM A", hospitalId: H_A },
      { id: DEPT_UMUM_B, code: "UMUM", name: "UMUM B", hospitalId: H_B },
      { id: DEPT_POLI_B, code: "POLI", name: "Poli B", hospitalId: H_B }
    ],
    appointments: [
      { id: APPT_A, patientId: PAT_A, doctorId: DOC_NULL, hospitalId: H_A, status: "SCHEDULED", scheduledAt: new Date("2026-12-30T01:00:00Z") },
      { id: APPT_B, patientId: PAT_B, doctorId: DOC_B, hospitalId: H_B, status: "SCHEDULED", scheduledAt: new Date("2026-12-30T02:00:00Z") },
      { id: APPT_MISMATCH, patientId: PAT_B, doctorId: DOC_NULL, hospitalId: H_A, status: "SCHEDULED", scheduledAt: new Date("2026-12-30T03:00:00Z") },
      { id: "appt-b-trace", patientId: PAT_B, doctorId: DOC_NULL_B, hospitalId: H_B, status: "SCHEDULED", scheduledAt: new Date("2026-12-30T04:00:00Z") }
    ],
    visits: [
      { id: V_A, hospitalId: H_A, patientId: PAT_A, doctorId: DOC_NULL, departmentId: DEPT_UMUM_A, appointmentId: null, jalur: "RAJAL", complaint: null, diagnosis: null, startedAt: new Date("2026-12-28T01:00:00Z"), endedAt: null, status: "IN_PROGRESS", closureType: null, guarantorId: null },
      { id: V_B, hospitalId: H_B, patientId: PAT_B, doctorId: DOC_B, departmentId: DEPT_POLI_B, appointmentId: null, jalur: "RAJAL", complaint: null, diagnosis: null, startedAt: new Date("2026-12-28T02:00:00Z"), endedAt: null, status: "IN_PROGRESS", closureType: null, guarantorId: null },
      { id: V_A_READY, hospitalId: H_A, patientId: PAT_A, doctorId: DOC_A, departmentId: DEPT_UMUM_A, appointmentId: null, jalur: "RAJAL", complaint: null, diagnosis: null, startedAt: new Date("2026-12-28T03:00:00Z"), endedAt: null, status: "IN_PROGRESS", closureType: "PULANG", guarantorId: null }
    ],
    assessments: [
      { id: "as-1", visitId: V_A_READY, notes: "awal", assessedAt: new Date("2026-12-28T03:01:00Z") }
    ],
    triages: [] as any[],
    admissions: [] as any[],
    closures: [
      { id: "cl-1", visitId: V_A_READY, type: "PULANG", closedAt: new Date("2026-12-28T04:00:00Z"), destination: null, notes: null, actorSub: null, actorLocalId: null }
    ],
    invoices: [
      { id: "inv-ready", visitId: V_A_READY, number: "INV-READY", status: "PAID", guarantorId: null, total: 100000 }
    ],
    medicalRecords: [
      { id: "rm-ready", visitId: V_A_READY, status: "FINAL" }
    ],
    resumes: [
      { id: "res-ready", visitId: V_A_READY, medicalRecordId: "rm-ready", summary: "Ringkasan final", issuedAt: new Date("2026-12-28T05:00:00Z"), actorSub: null, actorLocalId: null }
    ],
    users: [
      { id: "local-doctor", supabaseSub: "sub-doctor" }
    ],
    roleMap: {} as Record<string, string[]>,
    queueEntries: [] as any[],
    audits: [] as any[],
    seq: 0
  };

  const enrichVisit = (v: any) => ({
    ...v,
    patient: state.patients.find((p) => p.id === v.patientId) ?? null,
    doctor: state.doctors.find((d) => d.id === v.doctorId) ?? null,
    department: state.departments.find((d) => d.id === v.departmentId) ?? null,
    appointment: state.appointments.find((a) => a.id === v.appointmentId) ?? null,
    invoice: state.invoices.find((i) => i.visitId === v.id) ? { ...state.invoices.find((i) => i.visitId === v.id), items: [] } : null,
    guarantor: null,
    assessments: state.assessments.filter((a) => a.visitId === v.id),
    triages: state.triages.filter((t) => t.visitId === v.id),
    admission: state.admissions.find((a) => a.visitId === v.id) ?? null,
    occupancies: [],
    closure: state.closures.find((c) => c.visitId === v.id) ?? null,
    medicalRecord: state.medicalRecords.find((r) => r.visitId === v.id) ?? null,
    resume: state.resumes.find((r) => r.visitId === v.id) ?? null
  });

  const matchVisit = (v: any, w: any): boolean => {
    if (!w) return true;
    if (w.id && v.id !== w.id) return false;
    if (w.patientId && v.patientId !== w.patientId) return false;
    if (w.doctorId && v.doctorId !== w.doctorId) return false;
    if (w.hospitalId && v.hospitalId !== w.hospitalId) return false;
    if (w.jalur && v.jalur !== w.jalur) return false;
    if ("endedAt" in w && w.endedAt !== undefined && !notNullMatch(v.endedAt, w.endedAt)) return false;
    if (w.invoice && "is" in w.invoice) {
      const hasInvoice = state.invoices.some((i) => i.visitId === v.id);
      if (w.invoice.is === null && hasInvoice) return false;
      if (w.invoice.is !== null && !hasInvoice) return false;
    }
    if (w.OR && Array.isArray(w.OR)) {
      const hit = w.OR.some((clause: any) =>
        Object.entries(clause).some(([k, cond]: [string, any]) => {
          const nested = cond?.patient?.name?.contains ?? cond?.patient?.mrn?.contains ?? cond?.doctor?.name?.contains;
          if (!nested) return false;
          const hay = k.startsWith("patient")
            ? `${state.patients.find((p) => p.id === v.patientId)?.name ?? ""} ${state.patients.find((p) => p.id === v.patientId)?.mrn ?? ""}`
            : state.doctors.find((d) => d.id === v.doctorId)?.name ?? "";
          return hay.toLowerCase().includes(String(nested).toLowerCase());
        })
      );
      if (!hit) return false;
    }
    return true;
  };

  const common = {
    patient: {
      findFirst: async ({ where }: any) =>
        state.patients.find((p) => (!where.id || p.id === where.id) && (!where.hospitalId || p.hospitalId === where.hospitalId)) ?? null,
      findUnique: async ({ where }: any) => state.patients.find((p) => p.id === where.id) ?? null
    },
    doctor: {
      findFirst: async ({ where }: any) => state.doctors.find((d) => d.id === where.id) ?? null,
      findUnique: async ({ where }: any) => state.doctors.find((d) => d.id === where.id) ?? null
    },
    department: {
      findFirst: async ({ where }: any) =>
        state.departments.find((d) =>
          (!where.id || d.id === where.id) &&
          (!where.hospitalId || d.hospitalId === where.hospitalId) &&
          (!where.code || d.code === where.code)
        ) ?? null,
      findUnique: async ({ where }: any) => state.departments.find((d) => d.id === where.id) ?? null
    },
    appointment: {
      findFirst: async ({ where }: any) =>
        state.appointments.find((a) =>
          (!where.id || a.id === where.id) &&
          (!where.patientId || a.patientId === where.patientId) &&
          (!where.doctorId || a.doctorId === where.doctorId) &&
          (!where.hospitalId || (typeof where.hospitalId === "object" ? ("not" in where.hospitalId ? a.hospitalId !== where.hospitalId.not : true) : a.hospitalId === where.hospitalId))
        ) ?? null,
      findUnique: async ({ where }: any) => state.appointments.find((a) => a.id === where.id) ?? null,
      update: async ({ where, data }: any) => {
        const a = state.appointments.find((x) => x.id === where.id);
        if (a) Object.assign(a, data);
        return a;
      }
    },
    visit: {
      findFirst: async ({ where }: any) => {
        const v = state.visits.find((row) => matchVisit(row, where));
        return v ? enrichVisit(v) : null;
      },
      findUnique: async ({ where }: any) => {
        const v = state.visits.find((row) => row.id === where.id);
        return v ? enrichVisit(v) : null;
      },
      count: async ({ where }: any) => state.visits.filter((v) => matchVisit(v, where)).length,
      findMany: async ({ where, skip = 0, take = 100 }: any) =>
        state.visits
          .filter((v) => matchVisit(v, where))
          .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
          .slice(skip, skip + take)
          .map(enrichVisit),
      create: async ({ data }: any) => {
        const v = {
          id: `v-new-${++state.seq}`,
          endedAt: null,
          status: "IN_PROGRESS",
          closureType: null,
          diagnosis: null,
          startedAt: new Date("2026-12-29T01:00:00Z"),
          ...data
        };
        state.visits.push(v);
        return v;
      },
      update: async ({ where, data }: any) => {
        const v = state.visits.find((x) => x.id === where.id);
        if (v) Object.assign(v, data);
        return v;
      }
    },
    visitAssessment: {
      create: async ({ data }: any) => {
        const row = { id: `as-${++state.seq}`, notes: null, assessedAt: new Date("2026-12-29T01:00:00Z"), ...data };
        state.assessments.push(row);
        return row;
      },
      upsert: async ({ where, create, update }: any) => {
        let row = state.assessments.find((a) => a.visitId === where.visitId);
        if (!row) {
          row = { id: `as-${++state.seq}`, assessedAt: new Date("2026-12-29T01:00:00Z"), ...create };
          state.assessments.push(row);
        } else Object.assign(row, update);
        return row;
      }
    },
    emergencyTriage: {
      create: async ({ data }: any) => {
        const row = { id: `tr-${++state.seq}`, notes: null, actionReferred: false, triagedAt: new Date("2026-12-29T01:00:00Z"), ...data };
        state.triages.push(row);
        return row;
      },
      upsert: async ({ where, create, update }: any) => {
        let row = state.triages.find((t) => t.visitId === where.visitId);
        if (!row) {
          row = { id: `tr-${++state.seq}`, triagedAt: new Date("2026-12-29T01:00:00Z"), ...create };
          state.triages.push(row);
        } else Object.assign(row, update);
        return row;
      }
    },
    inpatientAdmission: {
      create: async ({ data }: any) => {
        const row = { id: `adm-${++state.seq}`, reason: null, careReferred: false, admittedAt: new Date("2026-12-29T01:00:00Z"), ...data };
        state.admissions.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = state.admissions.find((a) => a.visitId === where.visitId);
        if (!row) throw new Error("InpatientAdmission not found");
        Object.assign(row, data);
        return row;
      }
    },
    visitClosure: {
      findUnique: async ({ where }: any) => state.closures.find((c) => c.visitId === where.visitId) ?? null,
      upsert: async ({ where, create, update }: any) => {
        let row = state.closures.find((c) => c.visitId === where.visitId);
        if (!row) {
          row = { id: `cl-${++state.seq}`, createdAt: new Date(), updatedAt: new Date(), ...create };
          state.closures.push(row);
        } else Object.assign(row, update);
        return row;
      }
    },
    medicalRecord: {
      findFirst: async ({ where }: any) => state.medicalRecords.find((r) => r.visitId === where.visitId) ?? null
    },
    medicalRecordResume: {
      findUnique: async ({ where }: any) =>
        state.resumes.find((r) => (where.visitId ? r.visitId === where.visitId : r.id === where.id)) ?? null
    },
    queueEntry: {
      findFirst: async () => null
    },
    user: {
      findUnique: async ({ where }: any) => {
        const key = where.id ?? where.supabaseSub;
        const u = state.users.find((x) => (where.id ? x.id === where.id : x.supabaseSub === where.supabaseSub));
        const roles = state.roleMap[key] ?? [];
        if (!u && roles.length === 0) return null;
        return { id: key, supabaseSub: u?.supabaseSub ?? null, roles: roles.map((k) => ({ role: { key: k } })) };
      }
    },
    $transaction: async (fn: any) => fn(common)
  };

  const audit = { create: async (args: any) => { state.audits.push(args); } };
  const hospitalContext = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => DEPT_UMUM_A };
  const closure = new VisitClosureService(common as any, audit as any);
  const medicalRecords = new MedicalRecordsService(common as any, audit as any, {} as any, {} as any, {} as any);
  const visitsService = new VisitsService(
    common as any,
    audit as any,
    hospitalContext as any,
    closure,
    medicalRecords
  );
  const billingService = new BillingService(common as any, audit as any);

  return {
    state,
    prisma: common as unknown as PrismaService,
    visitsService,
    closure,
    visitsController: new VisitsController(visitsService),
    pathwaysController: new PathwaysController(visitsService),
    billingController: new BillingController(billingService)
  };
}

/** Pipeline produksi penuh dengan resolver decorator Nest asli. */
async function runPipeline<T>(options: {
  fixture: ReturnType<typeof makeFixture>;
  controllerClass: Function;
  handler: Function;
  actor: JwtPayload;
  sso?: boolean;
  params?: Record<string, string>;
  query?: Record<string, any>;
  body?: Record<string, any>;
  method?: string;
}): Promise<T> {
  const headers = options.sso
    ? { authorization: "Bearer sso-admin-test" }
    : { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` };
  const { context, req } = makeContext(options.controllerClass, options.handler, headers, options.method ?? "GET");
  // Simulasi tabel UserRole produksi untuk principal internal (peran dari DB, bukan klaim baru).
  if (options.actor.localUserId && !options.sso) {
    options.fixture.state.roleMap[options.actor.localUserId] = options.actor.roles;
  }
  const door = new DoorResolutionGuard(makeSsoDouble() as never, makeInternalGuard(options.actor));
  const permissions = new PermissionsGuard(reflector);
  const access = new ClinicalAccessService(options.fixture.prisma);
  const interceptor = new ClinicalAccessInterceptor(reflector, access);

  await door.canActivate(context);
  await permissions.canActivate(context);
  const key = routeKey(reflector, options.controllerClass, options.handler);
  expect(key).toBeTruthy();
  const args = resolveHandlerArgs(options.controllerClass, options.handler, context, {
    params: options.params,
    query: options.query,
    body: options.body
  });
  const observable = await interceptor.intercept(context, {
    handle: () => of((options.handler as any).apply(options.fixture[options.controllerClass === VisitsController ? "visitsController" : options.controllerClass === PathwaysController ? "pathwaysController" : "billingController"], args))
  });
  return await new Promise<T>((resolve, reject) => {
    observable.subscribe({ next: resolve as any, error: reject });
  });
}

describe("SA-SIMRS-0033 — A1–A14 kontrak produksi halaman Kunjungan", () => {
  it("A1: list internal ter-scope RS sesi (total ikut ter-scope); ADMIN_SSO lintas RS", async () => {
    const f = makeFixture();
    const res: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.list,
      actor: staffActor("DOCTOR")
    });
    expect(res.success).toBe(true);
    expect(res.data.map((v: any) => v.id)).toEqual([V_A_READY, V_A]);
    expect(res.meta.total).toBe(2);
    const ssoRes: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.list,
      actor: ADMIN_SSO, sso: true
    });
    expect(ssoRes.meta.total).toBe(3);
    expect(ssoRes.data.map((v: any) => v.id)).toContain(V_B);
  });

  it("A2: GET /visits/:id lintas RS → 404 anti-enumerasi; RS sendiri lolos", async () => {
    const f = makeFixture();
    try {
      await runPipeline({
        fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.get,
        actor: staffActor("DOCTOR"), params: { id: V_B }
      });
      throw new Error("expected 404");
    } catch (error) {
      expect(statusOf(error)).toBe(404);
      expect((error as HttpException).message).toBe("Visit not found");
    }
    const ok: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.get,
      actor: staffActor("DOCTOR"), params: { id: V_A }
    });
    expect(ok.id).toBe(V_A);
  });

  it("A3: DOCTOR create dengan dokter departmentId=NULL (kasus 0061) → department UMUM RS sesi + record jalur", async () => {
    const f = makeFixture();
    const createInput = { patientId: PAT_A, doctorId: DOC_NULL, jalur: "IGD" };
    const res: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.create,
      actor: staffActor("DOCTOR"), method: "POST", body: createInput
    });
    expect(res.hospitalId).toBe(H_A);
    expect(res.departmentId).toBe(DEPT_UMUM_A);
    expect(res.jalur).toBe("IGD");
    expect(f.state.assessments.filter((a) => a.visitId === res.id)).toHaveLength(1);
    expect(f.state.triages.filter((t) => t.visitId === res.id)).toHaveLength(1);
    const list: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.list,
      actor: staffActor("DOCTOR")
    });
    expect(list.data.map((v: any) => v.id)).toContain(res.id);
    expect(f.state.audits.at(-1)?.metadata?.hospitalId).toBe(H_A);
  });

  it("A4: pasien/dokter/appointment lintas RS → 404; tidak ada Visit terbuat", async () => {
    const f = makeFixture();
    const base = { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" };
    for (const body of [
      { ...base, patientId: PAT_B },
      { ...base, doctorId: DOC_B },
      { ...base, doctorId: DOC_NULL_B },
      { ...base, appointmentId: APPT_B },
      { ...base, appointmentId: APPT_MISMATCH },
      { ...base, departmentId: DEPT_POLI_B }
    ]) {
      try {
        await runPipeline({
          fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.create,
          actor: staffActor("DOCTOR"), method: "POST", body
        });
        throw new Error(`expected 404 for ${JSON.stringify(body)}`);
      } catch (error) {
        expect(statusOf(error)).toBe(404);
      }
    }
    expect(f.state.visits).toHaveLength(3);
  });

  it("A5: HOSPITAL_ADMIN baca lolos, seluruh mutasi visits.write → 403 PermissionsGuard", async () => {
    const f = makeFixture();
    const ha = staffActor("HOSPITAL_ADMIN");
    const reads = [VisitsController.prototype.list, VisitsController.prototype.get, VisitsController.prototype.getClosure, VisitsController.prototype.getResume];
    for (const handler of reads) {
      expect(reflector.get("permissions", handler)).toEqual(["visits.read"]);
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler, actor: ha, params: { id: handler === VisitsController.prototype.getResume ? V_A_READY : V_A } });
    }
    const writes: Array<[Function, Record<string, any>, string]> = [
      [VisitsController.prototype.create, { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" }, "POST"],
      [VisitsController.prototype.upsertAssessment, { notes: "x" }, "POST"],
      [VisitsController.prototype.upsertTriage, { notes: "x" }, "POST"],
      [VisitsController.prototype.updateAdmission, { reason: "x" }, "PATCH"],
      [VisitsController.prototype.recordClosure, { type: "PULANG" }, "POST"],
      [VisitsController.prototype.end, {}, "PUT"]
    ];
    for (const [handler, body, method] of writes) {
      expect(reflector.get("permissions", handler)).toEqual(["visits.write"]);
      try {
        await runPipeline({ fixture: f, controllerClass: VisitsController, handler, actor: ha, params: { id: V_A }, body, method });
        throw new Error(`expected 403 for ${handler.name}`);
      } catch (error) {
        expect(statusOf(error)).toBe(403);
      }
    }
    expect(f.state.visits).toHaveLength(3);
  });

  it("A6: DOCTOR & NURSE create lolos matriks Fase 7; detail-record asesmen/triage/admisi tersimpan", async () => {
    const f = makeFixture();
    for (const role of ["DOCTOR", "NURSE"]) {
      const res: any = await runPipeline({
        fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.create,
        actor: staffActor(role), method: "POST",
        body: { patientId: PAT_A, doctorId: DOC_NULL, jalur: role === "DOCTOR" ? "RAJAL" : "RANAP" }
      });
      expect(res.id).toBeTruthy();
    }
    const created = f.state.visits.slice(3);
    const docVisit = created[0];
    const nurseVisit = created[1];
    await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.upsertAssessment,
      actor: staffActor("DOCTOR"), method: "POST", params: { id: docVisit.id }, body: { notes: "asesmen RAJAL" }
    });
    expect(f.state.assessments.find((a) => a.visitId === docVisit.id)?.notes).toBe("asesmen RAJAL");
    await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.updateAdmission,
      actor: staffActor("NURSE"), method: "PATCH", params: { id: nurseVisit.id }, body: { reason: "admisi RANAP" }
    });
    expect(f.state.admissions.find((a) => a.visitId === nurseVisit.id)?.reason).toBe("admisi RANAP");
  });

  it("A7: closure dua tahap + error prasyarat BE berurutan; VISIT_END.actorId = localUserId (F-2)", async () => {
    const f = makeFixture();
    const actor = staffActor("DOCTOR");
    // Belum dicatat closureType → 400 penanda
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end, actor, method: "PUT", params: { id: V_A } });
      throw new Error("expected 400");
    } catch (error) {
      expect(statusOf(error)).toBe(400);
      expect((error as HttpException).message).toContain("Penutupan belum dicatat");
    }
    // Catat PULANG
    const saved: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.recordClosure,
      actor, method: "POST", params: { id: V_A }, body: { type: "PULANG" }
    });
    expect(saved.type).toBe("PULANG");
    const closureAudit = f.state.audits.find((a) => a.action === "VISIT_CLOSURE");
    expect(closureAudit.actorId).toBe(actor.localUserId);
    expect(closureAudit.metadata.actorSub).toBeNull();
    // Invoice belum PAID → 400 tagihan
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end, actor, method: "PUT", params: { id: V_A } });
      throw new Error("expected 400");
    } catch (error) {
      expect(statusOf(error)).toBe(400);
      expect((error as HttpException).message).toContain("Tagihan kunjungan belum lunas");
    }
    // RME belum ada → 400 RME
    f.state.invoices.push({ id: "inv-a", visitId: V_A, number: "INV-A", status: "PAID", guarantorId: null, total: 50000 });
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end, actor, method: "PUT", params: { id: V_A } });
      throw new Error("expected 400");
    } catch (error) {
      expect(statusOf(error)).toBe(400);
      expect((error as HttpException).message).toContain("Rekam medis (RME)");
    }
    // RME bukan FINAL → 400 final
    f.state.medicalRecords.push({ id: "rm-a", visitId: V_A, status: "DRAFT" });
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end, actor, method: "PUT", params: { id: V_A } });
      throw new Error("expected 400");
    } catch (error) {
      expect(statusOf(error)).toBe(400);
      expect((error as HttpException).message).toContain("RME belum final");
    }
    // Resume belum terbit → 400 resume
    f.state.medicalRecords[1].status = "FINAL";
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end, actor, method: "PUT", params: { id: V_A } });
      throw new Error("expected 400");
    } catch (error) {
      expect(statusOf(error)).toBe(400);
      expect((error as HttpException).message).toContain("Resume medis belum terbit");
    }
    // Resume terbit → end sukses + audit actorId internal (F-2)
    f.state.resumes.push({ id: "res-a", visitId: V_A, medicalRecordId: "rm-a", summary: "Sembuh", issuedAt: new Date(), actorSub: null, actorLocalId: null });
    const ended: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.end,
      actor, method: "PUT", params: { id: V_A }
    });
    expect(ended.endedAt).toBeTruthy();
    const endAudit = f.state.audits.find((a) => a.action === "VISIT_END");
    expect(endAudit.actorId).toBe(actor.localUserId);
    expect(endAudit.metadata.actorSub).toBeNull();
  });

  it("A8: GET /visits/:id/resume 404 sebelum terbit, ringkasan setelah RME FINAL", async () => {
    const f = makeFixture();
    const actor = staffActor("DOCTOR");
    try {
      await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.getResume, actor, params: { id: V_A } });
      throw new Error("expected 404");
    } catch (error) {
      expect(statusOf(error)).toBe(404);
      expect((error as HttpException).message).toContain("Resume medis belum terbit");
    }
    const res: any = await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.getResume, actor, params: { id: V_A_READY } });
    expect(res.summary).toBe("Ringkasan final");
  });

  it("A9: kunjungan baru muncul di GET /billing/visit-options kasir RS sama, tidak di RS lain", async () => {
    const f = makeFixture();
    const created: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.create,
      actor: staffActor("DOCTOR"), method: "POST", body: { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" }
    });
    const cashierA = staffActor("CASHIER", { hospitalId: H_A });
    const optionsA: any = await runPipeline({
      fixture: f, controllerClass: BillingController, handler: BillingController.prototype.visitOptions,
      actor: cashierA
    });
    expect(optionsA.data.map((v: any) => v.id)).toContain(created.id);
    const cashierB = staffActor("CASHIER", { hospitalId: H_B });
    const optionsB: any = await runPipeline({
      fixture: f, controllerClass: BillingController, handler: BillingController.prototype.visitOptions,
      actor: cashierB
    });
    expect(optionsB.data.map((v: any) => v.id)).not.toContain(created.id);
  });

  it("A10: CASHIER / PATIENT ditolak 403 pada /visits (guard permission + matriks PATIENT)", async () => {
    const f = makeFixture();
    for (const role of ["CASHIER", "PATIENT"]) {
      try {
        await runPipeline({ fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.list, actor: staffActor(role) });
        throw new Error(`expected 403 for ${role}`);
      } catch (error) {
        expect(statusOf(error)).toBe(403);
      }
    }
  });

  it("A11: ADMIN_SSO baca lintas RS (tenant null) dan endpoint closure tetap di satu controller", async () => {
    const f = makeFixture();
    const detail: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.get,
      actor: ADMIN_SSO, sso: true, params: { id: V_B }
    });
    expect(detail.id).toBe(V_B);
    const closureState: any = await runPipeline({
      fixture: f, controllerClass: VisitsController, handler: VisitsController.prototype.getClosure,
      actor: ADMIN_SSO, sso: true, params: { id: V_B }
    });
    expect(closureState.visitId).toBe(V_B);
    const { existsSync } = await import("node:fs");
    expect(existsSync("src/modules/visit-closure/visit-closure.controller.ts")).toBe(false);
  });

  it("A13: regresi SSO /pathways/visits list/get/create/update/assessment/triage/admission tetap jalan", async () => {
    const f = makeFixture();
    const list: any = await runPipeline({
      fixture: f, controllerClass: PathwaysController, handler: PathwaysController.prototype.list,
      actor: ADMIN_SSO, sso: true
    });
    expect(list.data.length).toBe(3);
    const detail: any = await runPipeline({
      fixture: f, controllerClass: PathwaysController, handler: PathwaysController.prototype.get,
      actor: ADMIN_SSO, sso: true, params: { id: V_B }
    });
    expect(detail.id).toBe(V_B);
    const created: any = await runPipeline({
      fixture: f, controllerClass: PathwaysController, handler: PathwaysController.prototype.create,
      actor: ADMIN_SSO, sso: true, method: "POST",
      body: { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" }
    });
    expect(created.hospitalId).toBe(H_A);
    await runPipeline({
      fixture: f, controllerClass: PathwaysController, handler: PathwaysController.prototype.assessment,
      actor: ADMIN_SSO, sso: true, method: "POST", params: { id: created.id }, body: { notes: "sso" }
    });
    expect(f.state.assessments.find((a) => a.visitId === created.id)?.notes).toBe("sso");
    await runPipeline({
      fixture: f, controllerClass: PathwaysController, handler: PathwaysController.prototype.update,
      actor: ADMIN_SSO, sso: true, method: "PUT", params: { id: created.id }, body: { diagnosis: "D" }
    });
    expect(f.state.visits.find((v) => v.id === created.id)?.diagnosis).toBe("D");
  });

  it("A14: 11 method service visits/closure tanpa actor & actor internal tanpa hospitalId → 403 (listMine dikecualikan)", async () => {
    const f = makeFixture();
    const { visitsService, closure } = f;
    const noTenant = staffActor("DOCTOR", { hospitalId: undefined });
    const calls: Array<[string, () => Promise<unknown>]> = [
      ["list", () => visitsService.list({}, undefined as any)],
      ["get", () => visitsService.get(V_A, undefined as any)],
      ["create", () => visitsService.create("local-doctor", { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" }, undefined as any)],
      ["update", () => visitsService.update("local-doctor", V_A, {}, undefined as any)],
      ["upsertAssessment", () => visitsService.upsertAssessment("local-doctor", V_A, {}, undefined as any)],
      ["upsertTriage", () => visitsService.upsertTriage("local-doctor", V_A, {}, undefined as any)],
      ["updateAdmission", () => visitsService.updateAdmission("local-doctor", V_A, {}, undefined as any)],
      ["getClosure", () => visitsService.getClosure(V_A, undefined as any)],
      ["recordClosure", () => visitsService.recordClosure("local-doctor", V_A, { type: "PULANG" } as any, undefined as any)],
      ["getResumeByVisit", () => visitsService.getResumeByVisit(V_A, undefined as any)],
      ["end", () => visitsService.end("local-doctor", V_A, undefined as any)],
      ["closure.get", () => closure.get(V_A, undefined as any)],
      ["closure.record", () => closure.record(undefined as any, V_A, { type: "PULANG" } as any)],
      ["closure.end", () => closure.end(undefined as any, V_A)]
    ];
    for (const [name, call] of calls) {
      try {
        await call();
        throw new Error(`expected 403 for ${name} without actor`);
      } catch (error) {
        expect(statusOf(error), `${name} without actor`).toBe(403);
        expect(error).toBeInstanceOf(ForbiddenException);
      }
    }
    for (const [name, call] of calls.slice(0, 11)) {
      const actor = noTenant;
      const runWithNoHospital: () => Promise<unknown> = () => {
        switch (name) {
          case "list": return visitsService.list({}, actor);
          case "get": return visitsService.get(V_A, actor);
          case "create": return visitsService.create("local-doctor", { patientId: PAT_A, doctorId: DOC_NULL, jalur: "RAJAL" }, actor);
          case "update": return visitsService.update("local-doctor", V_A, {}, actor);
          case "upsertAssessment": return visitsService.upsertAssessment("local-doctor", V_A, {}, actor);
          case "upsertTriage": return visitsService.upsertTriage("local-doctor", V_A, {}, actor);
          case "updateAdmission": return visitsService.updateAdmission("local-doctor", V_A, {}, actor);
          case "getClosure": return visitsService.getClosure(V_A, actor);
          case "recordClosure": return visitsService.recordClosure("local-doctor", V_A, { type: "PULANG" } as any, actor);
          case "getResumeByVisit": return visitsService.getResumeByVisit(V_A, actor);
          case "end": return visitsService.end("local-doctor", V_A, actor);
          default: throw new Error(name);
        }
      };
      try {
        await runWithNoHospital();
        throw new Error(`expected 403 for ${name} without hospitalId`);
      } catch (error) {
        expect(statusOf(error), `${name} without hospitalId`).toBe(403);
      }
    }
    // Lintas RS tetap 404 di semua permukaan baca/mutasi
    const actorB = staffActor("DOCTOR", { hospitalId: H_B });
    for (const [name, call] of [
      ["get", () => visitsService.get(V_A, actorB)],
      ["getClosure", () => visitsService.getClosure(V_A, actorB)],
      ["getResumeByVisit", () => visitsService.getResumeByVisit(V_A, actorB)],
      ["upsertAssessment", () => visitsService.upsertAssessment("local-doctor", V_A, {}, actorB)]
    ] as Array<[string, () => Promise<unknown>]>) {
      try {
        await call();
        throw new Error(`expected 404 cross-hospital ${name}`);
      } catch (error) {
        expect(statusOf(error), `cross-hospital ${name}`).toBe(404);
      }
    }
  });

  it("A12: audit seluruh controller klinis punya baris matriks; 3 koreksi matriks persis spec", () => {
    const matrixKeys = new Set(CLINICAL_ROLE_MATRIX.map((r) => r.key));
    expect(findMatrixRow("POST /visits")?.roles).toEqual(["DOCTOR", "NURSE", "SYSTEM_ADMIN"]);
    expect(findMatrixRow("PUT /visits/:id")?.roles).toContain("RECEPTIONIST");
    expect(findMatrixRow("GET /visits/:id/resume")?.roles).toEqual(findMatrixRow("GET /medical-records/visit/:visitId/resume")?.roles);
    for (const key of [
      "POST /visits/:id/assessment", "POST /visits/:id/triage", "PATCH /visits/:id/admission",
      "GET /visits/:id/closure", "POST /visits/:id/closure", "PUT /visits/:id/end"
    ]) {
      expect(matrixKeys.has(key), key).toBe(true);
    }
    expect(CLINICAL_CONTROLLERS.has("visits")).toBe(true);
  });
});

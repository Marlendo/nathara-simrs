/**
 * DEV-SIMRS-0074 — kontrak produksi section RME internal
 * (SA-SIMRS-0037 + sec_simrs_0037 T1/T2/T3 + koreksi K1/K2).
 * Runner: bun test test/uat28/medical_record_internal_door.test.ts (dari apps/backend)
 *
 * Rantai yang diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → ClinicalAccessInterceptor
 *     → MedicalRecordsController → MedicalRecordsService
 * Parameter controller di-resolve dari metadata decorator Nest asli
 * (ROUTE_ARGS_METADATA: @CurrentUser / @ActorId / @Param / @Body).
 * Prisma & SupabaseSsoGuard di-fake in-memory (ZERO DB / ZERO JWKS / ZERO secret / ZERO PII).
 */

import "reflect-metadata";

import { ExecutionContext, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { of } from "rxjs";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { INTERNAL_STAFF_COOKIE } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { BillingService } from "../../src/modules/billing/billing.service";
import { ClinicalAccessInterceptor, routeKey } from "../../src/modules/clinical-access/clinical-access.interceptor";
import { ClinicalAccessService } from "../../src/modules/clinical-access/clinical-access.service";
import { MedicalRecordsController } from "../../src/modules/medical-records/medical-records.controller";
import { MedicalRecordsService } from "../../src/modules/medical-records/medical-records.service";
import { VisitClosureService } from "../../src/modules/visit-closure/visit-closure.service";
import { VisitsController } from "../../src/modules/visits/visits.controller";
import { VisitsService } from "../../src/modules/visits/visits.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

const H_A = "rs-a";
const H_B = "rs-b";
const V_A = "v-a";
const V_A2 = "v-a-no-rme";
const V_B = "v-b";
const GUARANTOR_A = "guar-a";
const PAYLOAD = {
  chiefComplaint: "Keluhan utama uji",
  subjective: "Subjektif uji",
  objective: "Objektif uji",
  assessment: "Asesmen uji",
  plan: "Rencana uji"
};

const reflector = new Reflector();

/** Permission persis seed rbac-seed.ts (NURSE punya write tanpa finalize). */
const ROLE_PERMISSIONS: Record<string, string[]> = {
  DOCTOR: [
    "visits.read", "visits.write", "patients.read", "doctors.read", "billing.read",
    "medical-records.read", "medical-records.write", "medical-records.finalize"
  ],
  NURSE: [
    "visits.read", "visits.write", "patients.read", "doctors.read", "billing.read",
    "medical-records.read", "medical-records.write"
  ],
  HOSPITAL_ADMIN: [
    "visits.read", "patients.read", "doctors.read", "billing.read",
    "medical-records.read", "medical-records.write", "medical-records.finalize"
  ],
  RECEPTIONIST: ["visits.read", "patients.read", "doctors.read"],
  CASHIER: ["billing.read", "billing.write", "billing.approve", "patients.read", "reports.read"],
  PATIENT: ["medical-records.read"]
};

const ADMIN_SSO: JwtPayload = {
  sub: "sso-admin-sub",
  principalKind: "ADMIN_SSO",
  localUserId: "sso-admin-local",
  email: "admin@example.invalid",
  role: "admin",
  scope: "SIMRS",
  roles: [],
  permissions: ["*"]
};

function staffActor(role: string, over: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: `sub-${role.toLowerCase()}`,
    principalKind: "INTERNAL_STAFF",
    localUserId: `local-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@example.invalid`,
    roles: [role],
    permissions: ROLE_PERMISSIONS[role] ?? [],
    hospitalId: H_A,
    ...over
  };
}

const encryption = {
  encryptField: (value: string) => `enc:${Buffer.from(value).toString("base64")}`,
  encryptOptional: (value?: string | null) => (value ? `enc:${Buffer.from(value).toString("base64")}` : undefined),
  decryptOptional: (ciphertext?: string | null) => {
    if (!ciphertext) return undefined;
    if (!ciphertext.startsWith("enc:")) {
      throw new Error("Gagal dekripsi field (kunci salah/rotasi gagal) — fail-closed");
    }
    return Buffer.from(ciphertext.slice(4), "base64").toString("utf8");
  }
};

function makeFixture() {
  const state = {
    visits: [
      { id: V_A, hospitalId: H_A, endedAt: null, status: "IN_PROGRESS", guarantorId: null },
      { id: V_A2, hospitalId: H_A, endedAt: null, status: "IN_PROGRESS", guarantorId: null },
      { id: V_B, hospitalId: H_B, endedAt: null, status: "IN_PROGRESS", guarantorId: GUARANTOR_A }
    ],
    records: [] as Array<Record<string, any>>,
    invoices: [] as Array<Record<string, any>>,
    resumes: [] as Array<Record<string, any>>,
    actions: [] as Array<Record<string, any>>,
    audits: [] as Array<Record<string, any>>,
    users: [
      { id: "local-doctor", supabaseSub: null },
      { id: "local-nurse", supabaseSub: null },
      { id: "local-hospital_admin", supabaseSub: null },
      { id: "local-receptionist", supabaseSub: null },
      { id: "local-cashier", supabaseSub: null },
      { id: "local-patient", supabaseSub: null },
      { id: "sso-admin-local", supabaseSub: ADMIN_SSO.sub }
    ],
    roleMap: {} as Record<string, string[]>,
    seq: 0
  };

  const prisma: Record<string, any> = {
    visit: {
      findFirst: async ({ where }: any) =>
        state.visits.find(
          (v) => v.id === where.id && (!where.hospitalId || v.hospitalId === where.hospitalId)
        ) ?? null,
      findUnique: async ({ where }: any) => state.visits.find((v) => v.id === where.id) ?? null
    },
    patient: {
      findFirst: async () => null
    },
    guarantor: {
      findUnique: async ({ where }: any) =>
        state.visits.some((v) => v.guarantorId === where.id) ? { id: where.id } : null
    },
    user: {
      findUnique: async ({ where }: any) => {
        const id = where.id ?? where.supabaseSub;
        const u = state.users.find((row) => (where.id ? row.id === where.id : row.supabaseSub === where.supabaseSub));
        const roles = state.roleMap[id] ?? [];
        if (!u && roles.length === 0) return null;
        return { id, roles: roles.map((key) => ({ role: { key } })) };
      }
    },
    medicalRecord: {
      findFirst: async ({ where }: any) =>
        state.records.find((r) => (where.visitId ? r.visitId === where.visitId : r.id === where.id)) ?? null,
      findUnique: async ({ where, include }: any) => {
        const r = state.records.find((row) => (where.visitId ? row.visitId === where.visitId : row.id === where.id));
        if (!r) return null;
        const out: Record<string, any> = { ...r };
        if (include?.visit) {
          const visit = state.visits.find((v) => v.id === r.visitId) ?? null;
          out.visit = include.visit.select
            ? Object.fromEntries(Object.keys(include.visit.select).map((k) => [k, visit?.[k] ?? null]))
            : visit;
        }
        if (include?.diagnoses) out.diagnoses = r.diagnoses ?? [];
        if (include?.prescriptions) out.prescriptions = r.prescriptions ?? [];
        return out;
      },
      create: async ({ data }: any) => {
        const row = {
          id: `rm-${++state.seq}`,
          chiefComplaint: null as string | null,
          chiefComplaintEncrypted: null as string | null,
          subjectiveEncrypted: null as string | null,
          objectiveEncrypted: null as string | null,
          assessmentEncrypted: null as string | null,
          planEncrypted: null as string | null,
          signedAt: null,
          signatureData: null,
          addendum: null,
          diagnoses: [],
          prescriptions: [],
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data
        };
        state.records.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = state.records.find((r) => (where.visitId ? r.visitId === where.visitId : r.id === where.id));
        if (!row) throw new Error("MedicalRecord not found in fake");
        for (const [k, v] of Object.entries(data)) if (v !== undefined) row[k] = v;
        row.updatedAt = new Date();
        return row;
      }
    },
    billingInvoice: {
      findUnique: async ({ where }: any) =>
        state.invoices.find((i) => (where.visitId ? i.visitId === where.visitId : i.id === where.id)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `inv-${++state.seq}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.invoices.push(row);
        return row;
      }
    },
    medicalRecordResume: {
      findUnique: async ({ where }: any) =>
        state.resumes.find((r) => (where.visitId ? r.visitId === where.visitId : r.id === where.id)) ?? null,
      upsert: async ({ where, create, update }: any) => {
        let row = state.resumes.find((r) => r.visitId === where.visitId);
        if (!row) {
          row = { id: `res-${++state.seq}`, issuedAt: new Date(), ...create };
          state.resumes.push(row);
        } else Object.assign(row, update);
        return row;
      }
    },
    medicalActionExecution: {
      findMany: async () => []
    },
    $transaction: async (fn: any) => fn(prisma)
  };

  const audit = { create: async (args: any) => { state.audits.push(args); } };
  const results = { available: async () => ({ data: [] }) };
  const medicalRecords = new MedicalRecordsService(prisma as unknown as PrismaService, audit as any, encryption as any, results as any);
  const closure = new VisitClosureService(prisma as unknown as PrismaService, audit as any);
  const visitsService = new VisitsService(
    prisma as unknown as PrismaService,
    audit as any,
    { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => "dept" } as any,
    closure,
    medicalRecords
  );
  const billingService = new BillingService(prisma as unknown as PrismaService, audit as any);
  const medicalRecordsController = new MedicalRecordsController(medicalRecords);

  return {
    state,
    prisma,
    medicalRecords,
    medicalRecordsController,
    visitsService,
    visitsController: new VisitsController(visitsService),
    billingService
  };
}

type Fixture = ReturnType<typeof makeFixture>;

function makeContext(
  controllerClass: Function,
  handler: Function,
  headers: Record<string, string | undefined>,
  method = "GET"
): ExecutionContext {
  const req: Record<string, any> = { headers, method, user: undefined, internalSession: undefined };
  const res = {
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    append(k: string, v: string) { this.headers[k] = v; }
  };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
    getClass: () => controllerClass,
    getHandler: () => handler,
    getType: () => "http",
    getArgs: () => [req, res],
    getArgByIndex: (i: number) => [req, res][i]
  } as unknown as ExecutionContext;
}

function makeInternalGuard(principal?: JwtPayload): InternalSessionGuard {
  const session = {
    id: "sess-test",
    userId: principal?.localUserId,
    expiresAt: new Date(Date.now() + 3_600_000),
    absoluteExpiresAt: null,
    lastUsedAt: null,
    revokedAt: null
  };
  return new InternalSessionGuard({
    findByToken: async (token: string) => (token === "valid-staff-token" ? session : null),
    assertUsable: () => undefined,
    loadPrincipal: async (_s: unknown, audience: string) => {
      if (audience !== "staff") throw new ForbiddenException("Audience tidak diizinkan");
      if (!principal || principal.roles.includes("PATIENT")) {
        throw new ForbiddenException("Akses pasien non-aktif — gunakan layanan publik, bukan SIMRS internal");
      }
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

function resolveHandlerArgs(
  controllerClass: Function,
  handler: Function,
  ctx: ExecutionContext,
  input: { params?: Record<string, string>; body?: Record<string, any> }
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
    else if (paramtype === RouteParamtypes.BODY) args[entry.index] = input.body ?? {};
    else throw new Error(`Unhandled paramtype ${paramtype} in ${controllerClass.name}.${handler.name}`);
  }
  return args;
}

async function callRoute<T = any>(options: {
  fixture: Fixture;
  controller?: any;
  controllerClass?: Function;
  handler: Function;
  actor?: JwtPayload;
  sso?: boolean;
  params?: Record<string, string>;
  body?: Record<string, any>;
  method?: string;
}): Promise<T> {
  const controllerClass = options.controllerClass ?? MedicalRecordsController;
  const controller = options.controller ?? options.fixture.medicalRecordsController;
  const headers = options.sso
    ? { authorization: "Bearer sso-admin-test" }
    : { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` };
  const context = makeContext(controllerClass, options.handler, headers, options.method ?? "GET");
  if (options.actor?.localUserId && !options.sso) {
    options.fixture.state.roleMap[options.actor.localUserId] = options.actor.roles;
  }
  const door = new DoorResolutionGuard(makeSsoDouble() as never, makeInternalGuard(options.actor));
  const permissions = new PermissionsGuard(reflector);
  const access = new ClinicalAccessService(options.fixture.prisma as unknown as PrismaService);
  const interceptor = new ClinicalAccessInterceptor(reflector, access);

  await door.canActivate(context);
  await permissions.canActivate(context);
  const key = routeKey(reflector, controllerClass, options.handler);
  expect(key).toBeTruthy();
  const args = resolveHandlerArgs(controllerClass, options.handler, context, {
    params: options.params,
    body: options.body
  });
  const observable = await interceptor.intercept(context, {
    handle: () => of((options.handler as any).apply(controller, args))
  });
  return await new Promise<T>((resolve, reject) => {
    observable.subscribe({ next: resolve as any, error: reject });
  });
}

const A_DOCTOR = staffActor("DOCTOR");
const A_NURSE = staffActor("NURSE");
const A_DOCTOR_B = staffActor("DOCTOR", { hospitalId: H_B, localUserId: "local-doctor-b", sub: "sub-doctor-b" });

function createInvoice(fixture: Fixture, actor: JwtPayload, visitId: string) {
  return fixture.billingService.create(actor.localUserId, visitId, [], undefined, actor as any);
}

describe("DEV-SIMRS-0074 / SA-0037 + sec_0037 — RME internal door + K1/K2 + T1/T2/T3", () => {
  it("H1 + K1: DOCTOR internal RS-A buat draft; ciphertext only; GET round-trip; audit actor", async () => {
    const f = makeFixture();
    const res: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    expect(res.status).toBe("DRAFT");
    expect(res.chiefComplaint).toBe(PAYLOAD.chiefComplaint);
    expect(res.subjective).toBe(PAYLOAD.subjective);
    expect(res.assessment).toBe(PAYLOAD.assessment);

    const raw = f.state.records.find((r) => r.visitId === V_A)!;
    expect(raw.chiefComplaint).toBeNull(); // K1: tidak ada plaintext baru
    expect(raw.chiefComplaintEncrypted).toContain("enc:");
    expect(raw.chiefComplaintEncrypted).not.toContain(PAYLOAD.chiefComplaint);
    expect(raw.subjectiveEncrypted).toContain("enc:");
    expect(
      f.state.audits.find((a) => a.action === "MEDICAL_RECORD_UPDATE")?.actorId
    ).toBe(A_DOCTOR.localUserId);

    const read: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.getByVisit,
      actor: A_DOCTOR,
      params: { visitId: V_A }
    });
    expect(read.chiefComplaint).toBe(PAYLOAD.chiefComplaint);
    expect(read.plan).toBe(PAYLOAD.plan);

    // K1 backward compat: record lama plaintext-saja tetap terbaca; update menulis ciphertext baru
    f.state.records.push({
      id: "rm-legacy", visitId: V_A2, status: "DRAFT", chiefComplaint: "Keluhan lama", chiefComplaintEncrypted: null,
      subjectiveEncrypted: null, objectiveEncrypted: null, assessmentEncrypted: null, planEncrypted: null
    });
    const legacy: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.get,
      actor: A_DOCTOR,
      params: { id: "rm-legacy" }
    });
    expect(legacy.chiefComplaint).toBe("Keluhan lama");
    const updated: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.update,
      actor: A_DOCTOR,
      params: { id: "rm-legacy" },
      body: { chiefComplaint: "Keluhan baru" },
      method: "PATCH"
    });
    expect(updated.chiefComplaint).toBe("Keluhan baru");
    expect(f.state.records.find((r) => r.id === "rm-legacy")!.chiefComplaintEncrypted).toContain("enc:");
  });

  it("H2 + N1: billing butuh draft RME; tanpa RME tetap 400 Fase 6", async () => {
    const f = makeFixture();
    await expect(createInvoice(f, A_DOCTOR, V_A2)).rejects.toMatchObject({
      status: 400,
      message: "RME kunjungan belum ada — buat RME sebelum membuat tagihan (Fase 6)"
    });
    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    const invoice = await createInvoice(f, A_DOCTOR, V_A);
    expect(invoice.status).toBe("UNPAID");
    expect(invoice.visitId).toBe(V_A);
  });

  it("N2 + H3 + H4: finalize sebelum lunas 400; sesudah lunas FINAL + resume + audit benar", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await createInvoice(f, A_DOCTOR, V_A);

    await expect(
      callRoute({
        fixture: f,
        handler: MedicalRecordsController.prototype.finalize,
        actor: A_DOCTOR,
        params: { id: created.id },
        body: {},
        method: "POST"
      })
    ).rejects.toMatchObject({
      status: 400,
      message: "Tagihan kunjungan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME (Fase 6)"
    });
    expect(f.state.records.find((r) => r.id === created.id)!.status).toBe("DRAFT");
    expect(f.state.resumes.length).toBe(0);

    f.state.invoices[0].status = "PAID";
    const finalized: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: {},
      method: "POST"
    });
    expect(finalized.status).toBe("FINAL");
    expect(finalized.signedAt).toBeTruthy();
    expect(f.state.resumes.length).toBe(1);
    expect(f.state.resumes[0].actorLocalId).toBe(A_DOCTOR.localUserId); // T3
    expect(f.state.resumes[0].actorSub).toBeNull(); // T3: internal tidak punya sub
    expect(f.state.resumes[0].summary).toContain("Resume Medis — Nathara SIMRS");
    const issued = f.state.audits.find((a) => a.action === "RESUME_ISSUED")!;
    expect(issued.actorId).toBe(A_DOCTOR.localUserId);
    expect(issued.metadata.actorSub).toBeNull();
    expect(issued.metadata.counts).toEqual({ diagnoses: 0, actions: 0, prescriptions: 0, approvedResults: 0 });

    const resume: any = await callRoute({
      fixture: f,
      controllerClass: VisitsController,
      controller: f.visitsController,
      handler: VisitsController.prototype.getResume,
      actor: A_DOCTOR,
      params: { id: V_A }
    });
    expect(resume.summary).toBe(f.state.resumes[0].summary);

    // N6: PATCH record FINAL & create kedua ditolak 400
    await expect(
      callRoute({
        fixture: f,
        handler: MedicalRecordsController.prototype.update,
        actor: A_DOCTOR,
        params: { id: created.id },
        body: { plan: "Ubah" },
        method: "PATCH"
      })
    ).rejects.toMatchObject({ status: 400, message: "Cannot edit finalized medical record" });
    await expect(
      callRoute({
        fixture: f,
        handler: MedicalRecordsController.prototype.create,
        actor: A_DOCTOR,
        params: { visitId: V_A },
        body: PAYLOAD,
        method: "POST"
      })
    ).rejects.toMatchObject({ status: 400, message: "Medical record already exists for this visit" });
  });

  it("T2 + N5: NURSE write tanpa finalize tidak bisa menaikkan status lewat PATCH", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_NURSE,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await createInvoice(f, A_DOCTOR, V_A);
    f.state.invoices[0].status = "PAID";
    const updated: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.update,
      actor: A_NURSE,
      params: { id: created.id },
      body: { status: "FINAL", plan: "Rencana diperbarui perawat" },
      method: "PATCH"
    });
    expect(updated.status).toBe("DRAFT");
    expect(updated.plan).toBe("Rencana diperbarui perawat");
    expect(f.state.resumes.length).toBe(0);
  });

  it("N4: permission/audience — NURSE finalize 403, CASHIER/RECEPTIONIST 403, PATIENT 403", async () => {
    const f = makeFixture();
    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    const id = f.state.records[0].id;
    const cashier = staffActor("CASHIER");
    const receptionist = staffActor("RECEPTIONIST");
    const patient = staffActor("PATIENT");

    await expect(callRoute({
      fixture: f, handler: MedicalRecordsController.prototype.finalize, actor: A_NURSE,
      params: { id }, body: {}, method: "POST"
    })).rejects.toMatchObject({ status: 403, message: "Insufficient permissions" });
    for (const [actor, handler, params] of [
      [cashier, MedicalRecordsController.prototype.get, { id }],
      [receptionist, MedicalRecordsController.prototype.create, { visitId: V_A }],
      [patient, MedicalRecordsController.prototype.getByVisit, { visitId: V_A }],
      [patient, MedicalRecordsController.prototype.getResumeByVisit, { visitId: V_A }],
      [patient, MedicalRecordsController.prototype.addendum, { id }]
    ] as const) {
      await expect(callRoute({
        fixture: f, handler, actor: actor as JwtPayload, params: params as Record<string, string>,
        body: { chiefComplaint: "x", text: "x" }, method: "POST"
      })).rejects.toMatchObject({ status: 403 });
    }
  });

  it("K2: addendum internal 403 eksplisit; ADMIN_SSO lolos tenant-scope", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await createInvoice(f, A_DOCTOR, V_A);
    f.state.invoices[0].status = "PAID";
    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: {},
      method: "POST"
    });

    await expect(callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.addendum,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: { text: "Catatan tambahan internal" },
      method: "POST"
    })).rejects.toMatchObject({ status: 403, message: "Addendum internal tidak tersedia — gunakan jalur ADMIN_SSO" });
    expect(f.state.records[0].addendum).toBeNull();

    const ssoAddendum: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.addendum,
      actor: ADMIN_SSO,
      sso: true,
      params: { id: created.id },
      body: { text: "Catatan tambahan SSO" },
      method: "POST"
    });
    expect(ssoAddendum.addendum).toContain("Catatan tambahan SSO");
  });

  it("N3: lintas-RS semua 7 permukaan = 404 anti-enumerasi tanpa mutasi", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await createInvoice(f, A_DOCTOR, V_A);
    f.state.invoices[0].status = "PAID";
    const before = JSON.stringify(f.state.records);

    for (const [handler, params, body] of [
      [MedicalRecordsController.prototype.getByVisit, { visitId: V_A }, {}],
      [MedicalRecordsController.prototype.get, { id: created.id }, {}],
      [MedicalRecordsController.prototype.getResumeByVisit, { visitId: V_A }, {}],
      [MedicalRecordsController.prototype.create, { visitId: V_A }, PAYLOAD],
      [MedicalRecordsController.prototype.update, { id: created.id }, { plan: "Ubah RS-B" }],
      [MedicalRecordsController.prototype.finalize, { id: created.id }, {}]
    ] as const) {
      await expect(callRoute({
        fixture: f, handler, actor: A_DOCTOR_B, params: params as Record<string, string>,
        body: body as Record<string, any>, method: "POST"
      })).rejects.toMatchObject({ status: 404 });
    }
    // K2: aktor internal addendum = 403; service addendum tetap tenant-scoped (404 lintas RS)
    await expect(callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.addendum,
      actor: A_DOCTOR_B,
      params: { id: created.id },
      body: { text: "x" },
      method: "POST"
    })).rejects.toMatchObject({ status: 403 });
    await expect(
      f.medicalRecords.addendum(created.id, A_DOCTOR_B.localUserId, "x", A_DOCTOR_B)
    ).rejects.toMatchObject({ status: 404 });
    expect(JSON.stringify(f.state.records)).toBe(before);
    expect(f.state.resumes.length).toBe(0);
  });

  it("N7: setiap method service fail-closed 403 tanpa actor / tanpa hospitalId", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    const noTenant = staffActor("DOCTOR", { hospitalId: undefined });
    const calls: Array<[string, (actor: any) => Promise<unknown>]> = [
      ["getByVisit", (a) => f.medicalRecords.getByVisit(V_A, a)],
      ["get", (a) => f.medicalRecords.get(created.id, a)],
      ["getResumeByVisit", (a) => f.medicalRecords.getResumeByVisit(V_A, a)],
      ["create", (a) => f.medicalRecords.create(V_A2, A_DOCTOR.localUserId, PAYLOAD, a)],
      ["update", (a) => f.medicalRecords.update(created.id, A_DOCTOR.localUserId, { plan: "x" }, a)],
      ["finalize", (a) => f.medicalRecords.finalize(created.id, A_DOCTOR.localUserId, undefined, a)],
      ["addendum", (a) => f.medicalRecords.addendum(created.id, A_DOCTOR.localUserId, "x", a)]
    ];
    for (const [name, call] of calls) {
      await expect(call(undefined), `${name} tanpa actor`).rejects.toMatchObject({ status: 403 });
      await expect(call(noTenant), `${name} tanpa hospitalId`).rejects.toMatchObject({ status: 403 });
    }
  });

  it("S1: regresi ADMIN_SSO penuh lintas RS + actorSub/actorLocalId T3 benar", async () => {
    const f = makeFixture();
    f.state.visits.find((v) => v.id === V_B)!.guarantorId = null; // uji gerbang lunas (bukan penjamin)
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: ADMIN_SSO,
      sso: true,
      params: { visitId: V_B },
      body: PAYLOAD,
      method: "POST"
    });
    expect(created.status).toBe("DRAFT");
    const read: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.getByVisit,
      actor: ADMIN_SSO,
      sso: true,
      params: { visitId: V_B }
    });
    expect(read.chiefComplaint).toBe(PAYLOAD.chiefComplaint);
    const updated: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.update,
      actor: ADMIN_SSO,
      sso: true,
      params: { id: created.id },
      body: { objective: "Objektif SSO" },
      method: "PATCH"
    });
    expect(updated.objective).toBe("Objektif SSO");

    await createInvoice(f, ADMIN_SSO, V_B);
    await expect(callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: ADMIN_SSO,
      sso: true,
      params: { id: created.id },
      body: {},
      method: "POST"
    })).rejects.toMatchObject({ status: 400 }); // belum lunas
    f.state.invoices[0].status = "PAID";
    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: ADMIN_SSO,
      sso: true,
      params: { id: created.id },
      body: {},
      method: "POST"
    });

    expect(f.state.records.find((r) => r.id === created.id)!.status).toBe("FINAL");
    expect(f.state.resumes[0].actorSub).toBe(ADMIN_SSO.sub); // T3: sub SSO asli
    expect(f.state.resumes[0].actorLocalId).toBe(ADMIN_SSO.localUserId);
    expect(f.state.audits.find((a) => a.action === "RESUME_ISSUED")?.actorId).toBe(ADMIN_SSO.localUserId);
    const directResume: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.getResumeByVisit,
      actor: ADMIN_SSO,
      sso: true,
      params: { visitId: V_B }
    });
    expect(directResume.summary).toContain("Resume Medis");
  });

  it("T1: @AbacPolicy('doctor_patient') dicabut; AbacGuard global tidak disentuh", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(import.meta.dir, "../../src/modules/medical-records/medical-records.controller.ts"),
      "utf8"
    );
    expect(src).not.toContain("AbacPolicy");
    expect(src).not.toContain("AbacGuard");
    expect(src).toContain("DoorResolutionGuard, PermissionsGuard");
    expect(src).toContain('@InternalAudience("staff")');
  });
});

describe("DEV-SIMRS-0076 / SA-SIMRS-0039 + sec_simrs_0039 — SOAP di summary & snapshot", () => {
  const OLD_TAIL = [
    "Diagnosis:",
    "- Tidak ada diagnosis tercatat",
    "",
    "Tindakan:",
    "- Tidak ada tindakan tercatat",
    "",
    "Resep:",
    "- Tidak ada resep tercatat",
    "",
    "Hasil tersedia (APPROVED):",
    "- Tidak ada hasil tervalidasi tercatat"
  ];

  function paidInvoice(f: Fixture, actor: JwtPayload, visitId: string) {
    return (async () => {
      await createInvoice(f, actor, visitId);
      f.state.invoices[f.state.invoices.length - 1].status = "PAID";
    })();
  }

  it("§6.1.2/3/6: SOAP HTML → teks polos berurutan; resep/tindakan/hasil utuh; anti-gabung; payload jahat hilang", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: {
        chiefComplaint: "Nyeri perut sejak pagi",
        subjective:
          "<p>Sakit sejak pagi, <strong>mual</strong> dan demam</p><ul><li>muntah sekali</li><li>nyeri bertambah saat bergerak</li></ul><script>alert(1)</script>",
        objective: "<p>TD 120/80, nadi 88/menit.</p><p>Nyeri tekan perut kanan bawah.</p>",
        assessment: '<p>Apendisitis <em>dicurigai</em>.</p><img src=x onerror=alert(2)>',
        plan: "<p>USG abdomen. Puasa. Antibiotik sesuai resep.</p><br><p></p>"
      },
      method: "POST"
    });
    f.state.records.find((r) => r.id === created.id)!.prescriptions = [
      {
        status: "ACTIVE",
        items: [{ medicineName: "Paracetamol", dose: "500 mg", frequency: "3x sehari", duration: "3 hari", quantity: 9 }]
      }
    ];
    (f.medicalRecords as any).results = {
      available: async () => ({
        data: [{ kind: "LABORATORIUM", orderLabel: "Darah lengkap", detail: "Hemoglobin dalam batas terbaca" }]
      })
    };
    f.prisma.medicalActionExecution.findMany = async () => [
      { performedAt: new Date("2026-12-30T07:00:00.000Z"), notes: null, action: { code: "A1", name: "Tindakan uji" } }
    ];
    await paidInvoice(f, A_DOCTOR, V_A);

    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: {},
      method: "POST"
    });
    const summary: string = f.state.resumes[0].summary;
    expect(summary).toBe(
      [
        "Resume Medis — Nathara SIMRS",
        `Visit: ${V_A}`,
        "",
        "Keluhan utama:",
        "Nyeri perut sejak pagi",
        "",
        "Subjective (S):",
        "Sakit sejak pagi, mual dan demam\n- muntah sekali\n- nyeri bertambah saat bergerak",
        "",
        "Objective (O):",
        "TD 120/80, nadi 88/menit.\nNyeri tekan perut kanan bawah.",
        "",
        "Assessment (A):",
        "Apendisitis dicurigai.",
        "",
        "Plan (P):",
        "USG abdomen. Puasa. Antibiotik sesuai resep.",
        "",
        "Diagnosis:",
        "- Tidak ada diagnosis tercatat",
        "",
        "Tindakan:",
        "- Tindakan uji (A1) · 2026-12-30T07:00:00.000Z",
        "",
        "Resep:",
        "- Paracetamol · 500 mg · 3x sehari · 3 hari · 9",
        "",
        "Hasil tersedia (APPROVED):",
        "- [LABORATORIUM] Darah lengkap: Hemoglobin dalam batas terbaca"
      ].join("\n")
    );
    for (const forbidden of ["<p", "<strong", "<em", "<script", "alert(1)", "alert(2)", "onerror"]) {
      expect(summary).not.toContain(forbidden);
    }
    // Anti-gabung: keluhan lama & subjective masing-masing di bloknya
    expect(summary.indexOf("Keluhan utama:\nNyeri perut sejak pagi")).toBeLessThan(
      summary.indexOf("Subjective (S):\nSakit sejak pagi")
    );
    expect(summary).toContain("Subjective (S):\nSakit sejak pagi, mual dan demam");
    // Audit finalize tetap bersih (0 isi SOAP/PHI)
    const issued = f.state.audits.find((a) => a.action === "RESUME_ISSUED")!;
    expect(JSON.stringify(issued)).not.toContain("Nyeri perut");
    expect(JSON.stringify(issued)).not.toContain("Apendisitis");
  });

  it("§6.1.5: tanpa SOAP & chiefComplaint → summary byte-identik format lama", async () => {
    const f = makeFixture();
    f.state.records.push({
      id: "rm-no-soap",
      visitId: V_A,
      status: "DRAFT",
      chiefComplaint: null,
      chiefComplaintEncrypted: null,
      subjectiveEncrypted: null,
      objectiveEncrypted: null,
      assessmentEncrypted: null,
      planEncrypted: null,
      diagnoses: [],
      prescriptions: []
    });
    await paidInvoice(f, A_DOCTOR, V_A);
    const expectedOld = ["Resume Medis — Nathara SIMRS", `Visit: ${V_A}`, "", ...OLD_TAIL].join("\n");
    for (let i = 0; i < 2; i += 1) {
      await callRoute({
        fixture: f,
        handler: MedicalRecordsController.prototype.finalize,
        actor: A_DOCTOR,
        params: { id: "rm-no-soap" },
        body: {},
        method: "POST"
      });
      expect(f.state.resumes[0].summary).toBe(expectedOld);
    }
  });

  it("§6.1.4: resume sudah terbit = snapshot byte-identik (early-return tak tersentuh)", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await paidInvoice(f, A_DOCTOR, V_A);
    await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: {},
      method: "POST"
    });
    expect(f.state.resumes[0].summary).toContain("Subjective (S):\nSubjektif uji");

    // Simulasikan resume lama yang terbit sebelum deploy (format tanpa SOAP)
    const legacySummary = ["Resume Medis — Nathara SIMRS", `Visit: ${V_A}`, "", ...OLD_TAIL].join("\n");
    const legacyIssuedAt = new Date("2026-01-01T00:00:00.000Z");
    f.state.resumes[0].summary = legacySummary;
    f.state.resumes[0].issuedAt = legacyIssuedAt;
    const auditCount = f.state.audits.length;

    const result: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.finalize,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: {},
      method: "POST"
    });
    expect(result.status).toBe("FINAL");
    expect(f.state.resumes[0].summary).toBe(legacySummary);
    expect(f.state.resumes[0].issuedAt).toBe(legacyIssuedAt);
    expect(f.state.audits.length).toBe(auditCount);
  });

  it("sec #1 #6: kunci decrypt gagal → finalize gagal, TANPA resume & TANPA status FINAL", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: PAYLOAD,
      method: "POST"
    });
    await paidInvoice(f, A_DOCTOR, V_A);
    f.state.records.find((r) => r.id === created.id)!.subjectiveEncrypted = "kunci-salah-cipher";

    await expect(
      callRoute({
        fixture: f,
        handler: MedicalRecordsController.prototype.finalize,
        actor: A_DOCTOR,
        params: { id: created.id },
        body: {},
        method: "POST"
      })
    ).rejects.toThrow(/fail-closed/);
    expect(f.state.resumes.length).toBe(0);
    expect(f.state.records.find((r) => r.id === created.id)!.status).toBe("DRAFT");
    expect(f.state.audits.some((a) => a.action === "RESUME_ISSUED")).toBe(false);
  });

  it("sec #2: create/update service SEMANTIK TIDAK berubah (merge + omit-kosong no-op)", async () => {
    const f = makeFixture();
    const created: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.create,
      actor: A_DOCTOR,
      params: { visitId: V_A },
      body: { subjective: "<p>S awal</p>", assessment: "<p>A awal</p>" },
      method: "POST"
    });
    expect(created.plan).toBeUndefined();
    expect(f.state.records[0].planEncrypted).toBeUndefined();

    const merged: any = await callRoute({
      fixture: f,
      handler: MedicalRecordsController.prototype.update,
      actor: A_DOCTOR,
      params: { id: created.id },
      body: { assessment: "<p>A baru</p>", subjective: "" },
      method: "PATCH"
    });
    expect(merged.subjective).toBe("<p>S awal</p>"); // kosong = no-op (tidak terhapus)
    expect(merged.assessment).toBe("<p>A baru</p>");
    expect(merged.plan).toBeUndefined();
  });
});

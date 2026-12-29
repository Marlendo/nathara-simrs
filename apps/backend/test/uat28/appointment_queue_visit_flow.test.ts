/**
 * SA-SIMRS-0034 / PM-SIMRS-0030 — A1–A17 alur Janji Temu → Antrean → Kunjungan.
 * Runner: cd apps/backend && bun test test/uat28/appointment_queue_visit_flow.test.ts
 *
 * Rantai diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → Controller → Service → util bersama
 * Prisma / SSO / InternalSession di-fake in-memory (ZERO DB, ZERO JWKS, ZERO secret, ZERO PII).
 * Identitas aktor pada assertion hanya peran, bukan nama/email.
 */

import "reflect-metadata";

import { ExecutionContext, ForbiddenException, UnauthorizedException, ValidationPipe } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { AppointmentsController } from "../../src/modules/appointments/appointments.controller";
import { AppointmentsService } from "../../src/modules/appointments/appointments.service";
import { CreateAppointmentDto } from "../../src/modules/appointments/dto/create-appointment.dto";
import { UpdateAppointmentDto } from "../../src/modules/appointments/dto/update-appointment.dto";
import { AuditLogsService } from "../../src/modules/audit-logs/audit-logs.service";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { CreateQueueEntryDto } from "../../src/modules/queues/dto/create-queue-entry.dto";
import { QueuesController } from "../../src/modules/queues/queues.controller";
import { QueuesService } from "../../src/modules/queues/queues.service";
import { VisitClosureService } from "../../src/modules/visit-closure/visit-closure.service";
import { VisitsController } from "../../src/modules/visits/visits.controller";
import { VisitsService } from "../../src/modules/visits/visits.service";

const H_A = "rs-a";
const H_B = "rs-b";
const DEPT_UMUM_A = "dept-umum-a";
const DEPT_POLI_A = "dept-poli-a";
const DEPT_UMUM_B = "dept-umum-b";
const PAT_A = "pat-a";
const PAT_B = "pat-b";
const DOC_A = "doc-a";
const DOC_A2 = "doc-a2";
const DOC_NULL = "doc-null";
const DOC_B = "doc-b";
const DOC_B_NULL = "doc-b-null";

const at = (day: "30" | "31", hour: number) =>
  new Date(`2026-12-${day}T${String(hour).padStart(2, "0")}:00:00+07:00`);
const iso = (day: "30" | "31", hour: number) => at(day, hour).toISOString();
const inputIso = (day: "30" | "31", hour: number) => `2026-12-${day}T${String(hour).padStart(2, "0")}:00:00+07:00`;

type Principal = JwtPayload;
const principal = (role: string, permissions: string[], hospitalId = H_A): Principal => ({
  sub: `sub-${role.toLowerCase()}`,
  principalKind: "INTERNAL_STAFF",
  localUserId: `local-${role.toLowerCase()}`,
  email: `${role.toLowerCase()}@example.local`,
  roles: [role],
  permissions,
  hospitalId
});
const RECEPTIONIST = principal("RECEPTIONIST", [
  "appointments.read", "appointments.write", "queues.read", "queues.write",
  "departments.read", "patients.read", "visits.read"
]);
const HOSPITAL_ADMIN = principal("HOSPITAL_ADMIN", [
  "appointments.read", "appointments.write", "queues.read", "queues.write",
  "departments.read", "patients.read", "visits.read"
]);
const DOCTOR = principal("DOCTOR", [
  "appointments.read", "appointments.write", "queues.read", "visits.read", "visits.write",
  "departments.read", "patients.read"
]);
const NURSE = principal("NURSE", ["visits.read", "visits.write", "departments.read", "patients.read"]);
const CASHIER = principal("CASHIER", ["appointments.read", "billing.read"]);
const ADMIN_SSO: Principal = {
  sub: "sso-admin-sub",
  principalKind: "ADMIN_SSO",
  localUserId: "sso-admin-local",
  email: "admin@example.local",
  role: "admin",
  scope: "SIMRS",
  roles: [],
  permissions: ["*"]
};

const reflector = new Reflector();

function makeFixture() {
  const patients = [
    { id: PAT_A, mrn: "MRN-A", name: "Pasien A", hospitalId: H_A },
    { id: PAT_B, mrn: "MRN-B", name: "Pasien B", hospitalId: H_B }
  ];
  const departments = [
    { id: DEPT_UMUM_A, code: "UMUM", hospitalId: H_A },
    { id: DEPT_POLI_A, code: "POLI", hospitalId: H_A },
    { id: DEPT_UMUM_B, code: "UMUM", hospitalId: H_B }
  ];
  const doctors = [
    { id: DOC_A, code: "DR-A", name: "Dokter A", departmentId: DEPT_UMUM_A, specialty: "UMUM" },
    { id: DOC_A2, code: "DR-A2", name: "Dokter A2", departmentId: DEPT_POLI_A, specialty: "POLI" },
    { id: DOC_NULL, code: "DR-NULL", name: "Dokter Tanpa Departemen", departmentId: null as string | null, specialty: "-" },
    { id: DOC_B, code: "DR-B", name: "Dokter B", departmentId: DEPT_UMUM_B, specialty: "UMUM" },
    { id: DOC_B_NULL, code: "DR-BNULL", name: "Dokter B Tanpa Departemen", departmentId: null as string | null, specialty: "-" }
  ];
  const appointments: Array<Record<string, any>> = [];
  const queueEntries: Array<Record<string, any>> = [];
  const visits: Array<Record<string, any>> = [];
  const assessments: Array<Record<string, any>> = [];
  const triages: Array<Record<string, any>> = [];
  const admissions: Array<Record<string, any>> = [];
  const closures: Array<Record<string, any>> = [];
  const auditRows: Array<Record<string, any>> = [];
  const lockKeys: string[] = [];
  let seq = 0;
  let simulateConcurrentVisitCreate = false;

  const p = (id: string) => patients.find((x) => x.id === id) ?? null;
  const d = (id: string) => doctors.find((x) => x.id === id) ?? null;
  const dept = (id: string) => departments.find((x) => x.id === id) ?? null;

  const includeAppointment = (row: Record<string, any>) => ({
    ...row,
    patient: p(row.patientId),
    doctor: d(row.doctorId),
    department: dept(row.departmentId),
    visit: visits.find((v) => v.appointmentId === row.id)?.id
      ? { id: visits.find((v) => v.appointmentId === row.id)!.id }
      : null,
    queue: queueEntries.find((q) => q.appointmentId === row.id) ?? null
  });
  const includeQueue = (row: Record<string, any>) => {
    const appt = appointments.find((a) => a.id === row.appointmentId);
    return {
      ...row,
      patient: p(row.patientId),
      doctor: d(row.doctorId),
      department: dept(row.departmentId),
      appointment: appt ? { id: appt.id, status: appt.status, scheduledAt: appt.scheduledAt } : null
    };
  };
  const includeVisit = (row: Record<string, any>) => ({
    ...row,
    patient: p(row.patientId),
    doctor: d(row.doctorId),
    department: dept(row.departmentId),
    appointment: appointments.find((a) => a.id === row.appointmentId) ?? null,
    invoice: row.invoice ?? null,
    medicalRecord: row.medicalRecord ?? null,
    resume: row.resume ?? null,
    guarantor: null,
    assessments: assessments.filter((a) => a.visitId === row.id),
    triages: triages.filter((t) => t.visitId === row.id),
    admission: admissions.find((a) => a.visitId === row.id) ?? null,
    occupancies: [],
    closure: closures.find((c) => c.visitId === row.id) ?? null
  });

  const matchSimple = (row: Record<string, any>, where: Record<string, any> = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (v === undefined) return true;
      if (v && typeof v === "object" && "not" in v) return row[k] !== (v as any).not;
      return row[k] === v;
    });

  const queueEntry = {
    findFirst: async ({ where }: any) =>
      queueEntries.find((r) => matchSimple(r, where)) ?? null,
    findMany: async ({ where }: any) => queueEntries.filter((r) => matchSimple(r, where)).map(includeQueue),
    count: async ({ where }: any) => queueEntries.filter((r) => matchSimple(r, where)).length,
    aggregate: async ({ where }: any) => {
      const matching = queueEntries.filter(
        (r) =>
          r.hospitalId === where.hospitalId &&
          r.date >= where.date.gte &&
          r.date < where.date.lt
      );
      return { _max: { number: matching.length ? Math.max(...matching.map((m) => m.number)) : null } };
    },
    create: async ({ data }: any) => {
      if (data.appointmentId && queueEntries.some((q) => q.appointmentId === data.appointmentId)) {
        throw { code: "P2002" };
      }
      const row = { id: `q-${++seq}`, status: "WAITING", priority: "NORMAL", appointmentId: null, ...data };
      queueEntries.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = queueEntries.find((r) => matchSimple(r, where))!;
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      for (const r of queueEntries) {
        if (matchSimple(r, where)) {
          Object.assign(r, data);
          count++;
        }
      }
      return { count };
    }
  };
  const appointment = {
    findFirst: async ({ where }: any) =>
      appointments.find((r) => matchSimple(r, where)) ? includeAppointment(appointments.find((r) => matchSimple(r, where))!) : null,
    findMany: async ({ where }: any) => appointments.filter((r) => matchSimple(r, where)).map(includeAppointment),
    count: async ({ where }: any) => appointments.filter((r) => matchSimple(r, where)).length,
    findUnique: async ({ where }: any) => {
      const row = appointments.find((r) => r.id === where.id);
      return row ? includeAppointment(row) : null;
    },
    create: async ({ data }: any) => {
      const row = { id: `appt-${++seq}`, status: "SCHEDULED", ...data };
      appointments.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = appointments.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      for (const r of appointments) {
        if (matchSimple(r, where)) {
          Object.assign(r, data);
          count++;
        }
      }
      return { count };
    },
    delete: async ({ where }: any) => {
      const idx = appointments.findIndex((r) => r.id === where.id);
      const row = appointments[idx];
      appointments.splice(idx, 1);
      return row;
    }
  };
  const visit = {
    findFirst: async ({ where }: any) => {
      const row = visits.find((r) => matchSimple(r, where));
      return row ? includeVisit(row) : null;
    },
    findUnique: async ({ where }: any) => {
      const row = visits.find((r) => matchSimple(r, where));
      return row ? includeVisit(row) : null;
    },
    create: async ({ data }: any) => {
      if (simulateConcurrentVisitCreate) {
        simulateConcurrentVisitCreate = false;
        // Transaksi "pemenang" paralel meng-commit Visit lebih dulu → unique P2002.
        const winner = { id: `v-${++seq}`, status: "REGISTERED", endedAt: null, ...data };
        visits.push(winner);
        throw { code: "P2002" };
      }
      if (data.appointmentId && visits.some((v) => v.appointmentId === data.appointmentId)) {
        throw { code: "P2002" };
      }
      const row = { id: `v-${++seq}`, status: "REGISTERED", endedAt: null, ...data };
      visits.push(row);
      return row;
    },
    update: async ({ where, data }: any) => {
      const row = visits.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      for (const r of visits) {
        if (matchSimple(r, where)) {
          Object.assign(r, data);
          count++;
        }
      }
      return { count };
    }
  };
  const tx = {
    $executeRaw: async (_strings: TemplateStringsArray, key: string) => {
      lockKeys.push(key);
      return 0;
    },
    appointment,
    queueEntry,
    visit,
    visitAssessment: { create: async ({ data }: any) => assessments.push({ id: `a-${++seq}`, ...data }) },
    emergencyTriage: { create: async ({ data }: any) => triages.push({ id: `t-${++seq}`, ...data }) },
    inpatientAdmission: { create: async ({ data }: any) => admissions.push({ id: `i-${++seq}`, ...data }) },
    visitClosure: {
      findUnique: async ({ where }: any) => closures.find((c) => c.visitId === where.visitId) ?? null,
      upsert: async ({ create, update }: any) => {
        const existing = closures.find((c) => c.visitId === create.visitId);
        if (existing) Object.assign(existing, update);
        else closures.push({ id: `c-${++seq}`, ...create });
        return existing ?? closures[closures.length - 1];
      }
    }
  };
  const prisma = {
    ...tx,
    patient: { findFirst: async ({ where }: any) => patients.find((r) => matchSimple(r, where)) ?? null },
    doctor: { findFirst: async ({ where }: any) => doctors.find((r) => r.id === where.id) ?? null },
    department: {
      findFirst: async ({ where }: any) =>
        departments.find((r) => r.id === where.id && r.hospitalId === where.hospitalId) ??
        departments.find((r) => r.code === where.code && r.hospitalId === where.hospitalId) ??
        null
    },
    auditLog: { create: async ({ data }: any) => { auditRows.push(data); return data; } },
    $transaction: async (fn: any) => fn(tx)
  };
  const audit = new AuditLogsService(prisma as any);
  const context = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => DEPT_UMUM_A } as any;
  const closureService = new VisitClosureService(prisma as any, audit);
  const visitsService = new VisitsService(prisma as any, audit, context, closureService, {} as any);
  const queuesService = new QueuesService(prisma as any, audit, context);
  const appointmentsService = new AppointmentsService(prisma as any, audit, context);

  const apptController = new AppointmentsController(appointmentsService);
  const queueController = new QueuesController(queuesService);
  const visitsController = new VisitsController(visitsService);

  const sso = {
    canActivate: async (ctx: ExecutionContext) => {
      const req = ctx.switchToHttp().getRequest<any>();
      if (req.headers.authorization !== "Bearer sso-admin-test") throw new UnauthorizedException("SSO invalid");
      req.user = ADMIN_SSO;
      return true;
    }
  };
  const internal = {
    canActivate: async (ctx: ExecutionContext) => {
      const req = ctx.switchToHttp().getRequest<any>();
      if (req.headers.cookie !== "simrs_staff=valid-staff-token") throw new UnauthorizedException("session invalid");
      req.user = currentPrincipal;
      return true;
    }
  };
  const door = new DoorResolutionGuard(sso as any, internal as any);
  const permissions = new PermissionsGuard(reflector);
  let currentPrincipal: Principal = RECEPTIONIST;

  /** DoorResolutionGuard → PermissionsGuard → controller handler ASLI. */
  async function call(
    controller: any,
    handler: Function,
    actor: Principal,
    args: any[]
  ): Promise<any> {
    currentPrincipal = actor;
    const req: any = {
      headers:
        actor.principalKind === "ADMIN_SSO"
          ? { authorization: "Bearer sso-admin-test" }
          : { cookie: "simrs_staff=valid-staff-token" },
      method: "POST",
      user: undefined
    };
    const res = { headers: {} as Record<string, string>, setHeader() {}, append() {} };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
      getClass: () => controller.constructor,
      getHandler: () => handler,
      getType: () => "http",
      getArgs: () => [req, res, ...args],
      getArgByIndex: (i: number) => [req, res, ...args][i]
    } as unknown as ExecutionContext;
    await door.canActivate(ctx);
    permissions.canActivate(ctx);
    return handler.apply(controller, args);
  }

  return {
    patients, departments, doctors, appointments, queueEntries, visits, assessments, auditRows, lockKeys,
    prisma, appointmentsService, queuesService, closureService, apptController, queueController, visitsController,
    call,
    setConcurrentVisitCreate: (v: boolean) => { simulateConcurrentVisitCreate = v; },
    includeVisit
  };
}

type Fixture = ReturnType<typeof makeFixture>;

async function book(f: Fixture, actor = RECEPTIONIST, over: Record<string, any> = {}) {
  return f.call(f.apptController, AppointmentsController.prototype.create, actor, [
    actor.localUserId, actor,
    { patientId: PAT_A, doctorId: DOC_A, scheduledAt: inputIso("30", 9), ...over }
  ]);
}
async function status(f: Fixture, id: string, statusValue: string, actor = RECEPTIONIST) {
  return f.call(f.apptController, AppointmentsController.prototype.setStatus, actor, [
    actor.localUserId, actor, id, { status: statusValue }
  ]);
}
async function edit(f: Fixture, id: string, dto: any, actor = RECEPTIONIST) {
  return f.call(f.apptController, AppointmentsController.prototype.update, actor, [
    actor.localUserId, actor, id, dto
  ]);
}
async function queueStatus(f: Fixture, id: string, statusValue: string, actor = RECEPTIONIST) {
  return f.call(f.queueController, QueuesController.prototype.setStatus, actor, [
    actor.localUserId, actor, id, { status: statusValue }
  ]);
}
function closeVisitPrereq(f: Fixture, visitId: string) {
  const v = f.visits.find((x) => x.id === visitId)!;
  v.closureType = "PULANG";
  v.invoice = { id: `inv-${visitId}`, status: "PAID", guarantorId: null };
  v.medicalRecord = { id: `rme-${visitId}`, status: "FINAL" };
  v.resume = { id: `res-${visitId}` };
}

describe("SA-SIMRS-0034 A1–A15 — alur janji → antrean → kunjungan (guard + service produksi)", () => {
  it("A1: buat janji → tepat 1 antrean WAITING, nomor max+1, date=scheduledAt penuh; visit 0", async () => {
    const f = makeFixture();
    const created = await book(f);
    expect(created.status).toBe("SCHEDULED");
    expect(created.queue).toBeTruthy();
    expect(created.queue.number).toBe(1);
    expect(created.queue.status).toBe("WAITING");
    expect(created.queue.date.toISOString()).toBe(created.scheduledAt.toISOString());
    expect(f.queueEntries).toHaveLength(1);
    expect(f.queueEntries[0].appointmentId).toBe(created.id);
    expect(f.queueEntries[0].patientId).toBe(PAT_A);
    expect(f.queueEntries[0].doctorId).toBe(DOC_A);
    expect(f.queueEntries[0].departmentId).toBe(DEPT_UMUM_A);
    expect(f.visits).toHaveLength(0);
    expect(f.lockKeys).toEqual(["queue:rs-a:2026-12-30"]);
    const audit = f.auditRows.find((a) => a.action === "APPOINTMENT_BOOK")!;
    expect(audit.metadata).toMatchObject({ queueEntryId: f.queueEntries[0].id, queueNumber: 1 });
  });

  it("A2: reschedule beda hari → nomor baru max hari tujuan +1, celah hari asal tidak terpakai", async () => {
    const f = makeFixture();
    // Walk-in lebih dulu di hari asal (no. 1) → janji mendapat no. 2.
    await f.call(f.queueController, QueuesController.prototype.create, RECEPTIONIST, [
      RECEPTIONIST.localUserId, RECEPTIONIST,
      { patientId: PAT_A, doctorId: DOC_A, date: "2026-12-30" }
    ]);
    const appt = await book(f);
    expect(appt.queue.number).toBe(2);
    // Antrean lain di hari tujuan sebagai penanda max.
    await f.call(f.queueController, QueuesController.prototype.create, RECEPTIONIST, [
      RECEPTIONIST.localUserId, RECEPTIONIST,
      { patientId: PAT_A, doctorId: DOC_A, date: "2026-12-31" }
    ]);
    const moved = await edit(f, appt.id, { scheduledAt: inputIso("31", 14) });
    expect(moved.queue.date.toISOString()).toBe(iso("31", 14));
    expect(moved.queue.number).toBe(2);
    expect(moved.queue.status).toBe("WAITING");
    expect(f.lockKeys).toEqual([
      "queue:rs-a:2026-12-30", "queue:rs-a:2026-12-30", "queue:rs-a:2026-12-31", "queue:rs-a:2026-12-31"
    ]);
    // Hari asal tetap memakai agregat max+1 existing (tanpa lock hari asal, SA §3.2 langkah 4).
    const after = await f.call(f.queueController, QueuesController.prototype.create, RECEPTIONIST, [
      RECEPTIONIST.localUserId, RECEPTIONIST,
      { patientId: PAT_A, doctorId: DOC_A, date: "2026-12-30" }
    ]);
    expect(after.number).toBe(2);
    expect(f.auditRows.find((a) => a.action === "APPOINTMENT_RESCHEDULE")!.metadata).toMatchObject({
      queueDayChanged: true, queueNumberAfter: 2
    });
  });

  it("A3: reschedule hari sama (jam, dokter, departemen, pasien) → nomor tetap, field sinkron", async () => {
    const f = makeFixture();
    const appt = await book(f);
    const updated = await edit(f, appt.id, {
      patientId: PAT_A, doctorId: DOC_A2, departmentId: DEPT_POLI_A, scheduledAt: inputIso("30", 11)
    });
    expect(updated.queue.number).toBe(1);
    expect(updated.queue.date.toISOString()).toBe(iso("30", 11));
    expect(updated.queue.doctorId).toBe(DOC_A2);
    expect(updated.queue.departmentId).toBe(DEPT_POLI_A);
    expect(updated.queue.status).toBe("WAITING");
    expect(f.lockKeys).toEqual(["queue:rs-a:2026-12-30"]);
  });

  it("A4: batal dari SCHEDULED → appt CANCELLED, queue CANCEL, visit 0; batal ulang idempoten", async () => {
    const f = makeFixture();
    const appt = await book(f);
    const cancelled = await status(f, appt.id, "CANCELLED");
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.queue.status).toBe("CANCEL");
    expect(f.visits).toHaveLength(0);
    const again = await status(f, appt.id, "CANCELLED");
    expect(again.status).toBe("CANCELLED");
    expect(f.queueEntries[0].status).toBe("CANCEL");
  });

  it("A5: CHECKED_IN → appt IN_PROGRESS + tepat 1 Visit RAJAL + asesmen + queue IN_PROGRESS + audit", async () => {
    const f = makeFixture();
    const appt = await book(f);
    const checked = await status(f, appt.id, "CHECKED_IN");
    expect(checked.status).toBe("IN_PROGRESS");
    expect(checked.queue.status).toBe("IN_PROGRESS");
    expect(f.visits).toHaveLength(1);
    const v = f.visits[0];
    expect(v).toMatchObject({
      jalur: "RAJAL", appointmentId: appt.id, patientId: PAT_A, doctorId: DOC_A,
      departmentId: DEPT_UMUM_A, complaint: null, guarantorId: null, endedAt: null
    });
    expect(f.assessments.some((a) => a.visitId === v.id)).toBe(true);
    const apptAudit = f.auditRows.find((a) => a.action === "status" && a.entity === "Appointment")!;
    expect(apptAudit.metadata).toMatchObject({
      status: "IN_PROGRESS", triggeredBy: "CHECKED_IN", visitId: v.id, checkedInBy: RECEPTIONIST.localUserId
    });
    const visitAudit = f.auditRows.find((a) => a.entity === "Visit")!;
    expect(visitAudit.metadata).toMatchObject({ source: "APPOINTMENT_CHECK_IN", jalur: "RAJAL", appointmentId: appt.id });
  });

  it("A6: check-in ganda serial & konkuren P2002 → tepat 1 Visit, appt+queue IN_PROGRESS", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CHECKED_IN");
    await status(f, appt.id, "CHECKED_IN");
    expect(f.visits).toHaveLength(1);
    const f2 = makeFixture();
    const appt2 = await book(f2);
    f2.setConcurrentVisitCreate(true);
    const checked = await status(f2, appt2.id, "CHECKED_IN");
    expect(checked.status).toBe("IN_PROGRESS");
    expect(f2.queueEntries[0].status).toBe("IN_PROGRESS");
    expect(f2.visits).toHaveLength(1);
  });

  it("A7: batal saat IN_PROGRESS pasca-check-in → visit utuh, queue CANCEL", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CHECKED_IN");
    const cancelled = await status(f, appt.id, "CANCELLED");
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.queue.status).toBe("CANCEL");
    expect(f.visits).toHaveLength(1);
    expect(f.visits[0].endedAt).toBeNull();
    expect(f.visits[0].status).toBe("REGISTERED");
  });

  it("A8: end visit atas janji batal → visit DONE, appt tetap CANCELLED, queue tetap CANCEL", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CHECKED_IN");
    await status(f, appt.id, "CANCELLED");
    const visitId = f.visits[0].id;
    closeVisitPrereq(f, visitId);
    await f.call(f.visitsController, VisitsController.prototype.end, DOCTOR, [
      DOCTOR.localUserId, DOCTOR, visitId
    ]);
    expect(f.visits[0].status).toBe("DONE");
    expect(f.visits[0].endedAt).not.toBeNull();
    expect(f.appointments[0].status).toBe("CANCELLED");
    expect(f.queueEntries[0].status).toBe("CANCEL");
    const endAudit = f.auditRows.find((a) => a.action === "VISIT_END")!;
    expect(endAudit.metadata.appointmentSkipped).toBe(true);
    expect(endAudit.metadata.appointmentStatusAfter).toBe("CANCELLED");
  });

  it("A9: end visit normal → appt COMPLETED + queue DONE; end kedua ditolak 400", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CHECKED_IN");
    const visitId = f.visits[0].id;
    closeVisitPrereq(f, visitId);
    await f.call(f.visitsController, VisitsController.prototype.end, DOCTOR, [
      DOCTOR.localUserId, DOCTOR, visitId
    ]);
    expect(f.appointments[0].status).toBe("COMPLETED");
    expect(f.queueEntries[0].status).toBe("DONE");
    await expect(
      f.call(f.visitsController, VisitsController.prototype.end, DOCTOR, [DOCTOR.localUserId, DOCTOR, visitId])
    ).rejects.toThrow();
  });

  it("A10: IN_PROGRESS manual → visit 0, lalu CHECKED_IN membuat visit; COMPLETED manual; transisi terminal ditolak", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "IN_PROGRESS");
    expect(f.queueEntries[0].status).toBe("IN_PROGRESS");
    expect(f.visits).toHaveLength(0);
    await status(f, appt.id, "CHECKED_IN");
    expect(f.visits).toHaveLength(1);
    await expect(status(f, appt.id, "SCHEDULED")).rejects.toThrow();
    const appt2 = await book(f);
    await status(f, appt2.id, "COMPLETED");
    expect(f.queueEntries[1].status).toBe("DONE");
    expect(f.visits).toHaveLength(1);
    await expect(status(f, appt2.id, "CANCELLED")).rejects.toThrow();
    await expect(status(f, appt2.id, "CHECKED_IN")).rejects.toThrow();
    const appt3 = await book(f);
    await status(f, appt3.id, "CANCELLED");
    await expect(status(f, appt3.id, "COMPLETED")).rejects.toThrow();
  });

  it("A11: kunci 409 baris janji (tenant dulu), walk-in jalan; POST /queies suntikan appointmentId → walk-in", async () => {
    const f = makeFixture();
    const appt = await book(f);
    const qId = appt.queue.id;
    await expect(queueStatus(f, qId, "WAITING")).rejects.toThrow("Antrean berasal dari janji temu — ubah lewat Janji Temu");
    expect(f.queueEntries[0].status).toBe("WAITING");
    const walkIn = await f.call(f.queueController, QueuesController.prototype.create, RECEPTIONIST, [
      RECEPTIONIST.localUserId, RECEPTIONIST, { patientId: PAT_A, date: "2026-12-30" }
    ]);
    expect((await queueStatus(f, walkIn.id, "CALLED")).status).toBe("CALLED");
    // Whitelist global ValidationPipe membuang injeksi appointmentId.
    const dto = (await new ValidationPipe({ whitelist: true }).transform(
      { patientId: PAT_A, date: "2026-12-30", appointmentId: appt.id },
      { type: "body", metatype: CreateQueueEntryDto }
    )) as CreateQueueEntryDto;
    expect((dto as any).appointmentId).toBeUndefined();
    const created = await f.queuesService.create(RECEPTIONIST.localUserId, dto, RECEPTIONIST);
    expect(created.appointmentId).toBeNull();
  });

  it("A12: lintas RS 404 semua permukaan; mismatch departemen satu RS 400; queue RS-B 404 bukan 409", async () => {
    const f = makeFixture();
    // Jejak historis dokter dept-NULL di RS-B.
    f.appointments.push({
      id: "appt-h-b", patientId: PAT_B, doctorId: DOC_B_NULL, hospitalId: H_B,
      departmentId: DEPT_UMUM_B, scheduledAt: at("30", 9), status: "SCHEDULED"
    });
    await expect(book(f, RECEPTIONIST, { patientId: PAT_B })).rejects.toThrow("Patient not found");
    await expect(book(f, RECEPTIONIST, { doctorId: DOC_B })).rejects.toThrow(/current hospital/);
    await expect(book(f, RECEPTIONIST, { doctorId: DOC_B_NULL })).rejects.toThrow(/current hospital/);
    await expect(book(f, RECEPTIONIST, { departmentId: DEPT_UMUM_B })).rejects.toThrow("Department not found");
    await expect(book(f, RECEPTIONIST, { doctorId: DOC_A2, departmentId: DEPT_UMUM_A })).rejects.toThrow(
      "Departemen tidak sesuai dengan departemen dokter — pilih dokter di departemen terpilih atau kosongkan departemen"
    );
    const appt = await book(f);
    await expect(f.appointmentsService.get(appt.id, principal("HOSPITAL_ADMIN", [], H_B))).rejects.toThrow("Appointment not found");
    await expect(edit(f, appt.id, { patientId: PAT_B })).rejects.toThrow("Patient not found");
    const otherStaff = principal("HOSPITAL_ADMIN", ["appointments.write", "queues.write", "visits.write"], H_B);
    await expect(status(f, appt.id, "CANCELLED", otherStaff)).rejects.toThrow("Appointment not found");
    await expect(
      f.call(f.apptController, AppointmentsController.prototype.remove, RECEPTIONIST, [RECEPTIONIST.localUserId, RECEPTIONIST, appt.id])
    ).rejects.toThrow();
    const qB = { id: "q-b", appointmentId: "appt-h-b", hospitalId: H_B, status: "WAITING" };
    f.queueEntries.push(qB);
    // Aktor RS-A mengakses antrean RS-B → 404 tenant DULU (bukan 409 kunci asal-janji).
    await expect(queueStatus(f, qB.id, "WAITING", RECEPTIONIST)).rejects.toThrow("Queue entry not found");
  });

  it("A13: dokter dept-NULL jalur janji → dengan departemen eksplisit / tanpa eksplisit (UMUM) → visit sama", async () => {
    const f = makeFixture();
    const a1 = await book(f, RECEPTIONIST, { doctorId: DOC_NULL, departmentId: DEPT_POLI_A });
    expect(a1.status).toBe("SCHEDULED");
    expect(a1.departmentId).toBe(DEPT_POLI_A);
    expect(a1.queue.departmentId).toBe(DEPT_POLI_A);
    await status(f, a1.id, "CHECKED_IN");
    expect(f.visits[0].departmentId).toBe(DEPT_POLI_A);

    const a2 = await book(f, RECEPTIONIST, { doctorId: DOC_NULL });
    expect(a2.departmentId).toBe(DEPT_UMUM_A);
    expect(a2.queue.departmentId).toBe(DEPT_UMUM_A);
    await status(f, a2.id, "CHECKED_IN");
    expect(f.visits[1].departmentId).toBe(DEPT_UMUM_A);
  });

  it("A14: IN_PROGRESS+visit → perubahan penentu 400, notes saja 200; terminal 400", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CHECKED_IN");
    await expect(edit(f, appt.id, { doctorId: DOC_A2 })).rejects.toThrow(
      "Janji sedang berlangsung dan kunjungan sudah terbuat — pasien, dokter, departemen, dan jadwal tidak dapat diubah"
    );
    await expect(edit(f, appt.id, { scheduledAt: inputIso("31", 9) })).rejects.toThrow();
    expect(f.queueEntries[0].number).toBe(1);
    expect(f.queueEntries[0].date.toISOString()).toBe(iso("30", 9));
    expect((await edit(f, appt.id, { notes: "catatan" })).notes).toBe("catatan");
    await status(f, appt.id, "COMPLETED");
    await expect(edit(f, appt.id, { notes: "x" })).rejects.toThrow();
  });

  it("A15: batas wewenang — RECEPTIONIST/HA check-in 200+visit, POST /visits 403; DOCTOR keduanya; DOCTOR buat janji → antrean", async () => {
    const f = makeFixture();
    const a1 = await book(f, RECEPTIONIST);
    await status(f, a1.id, "CHECKED_IN", RECEPTIONIST);
    expect(f.visits).toHaveLength(1);
    expect(f.auditRows.filter((a) => a.metadata?.checkedInBy === RECEPTIONIST.localUserId).length).toBeGreaterThan(0);
    await expect(
      f.call(f.visitsController, VisitsController.prototype.create, RECEPTIONIST, [
        RECEPTIONIST, RECEPTIONIST.localUserId,
        { patientId: PAT_A, doctorId: DOC_A, jalur: "RAJAL" }
      ])
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.visits).toHaveLength(1);

    const a2 = await book(f, HOSPITAL_ADMIN);
    await status(f, a2.id, "CHECKED_IN", HOSPITAL_ADMIN);
    expect(f.visits).toHaveLength(2);
    await expect(
      f.call(f.visitsController, VisitsController.prototype.create, HOSPITAL_ADMIN, [
        HOSPITAL_ADMIN, HOSPITAL_ADMIN.localUserId,
        { patientId: PAT_A, doctorId: DOC_A, jalur: "RAJAL" }
      ])
    ).rejects.toBeInstanceOf(ForbiddenException);

    const a3 = await book(f, DOCTOR);
    expect(f.queueEntries.some((q) => q.appointmentId === a3.id)).toBe(true);
    await status(f, a3.id, "CHECKED_IN", DOCTOR);
    await f.call(f.visitsController, VisitsController.prototype.create, DOCTOR, [
      DOCTOR, DOCTOR.localUserId, { patientId: PAT_A, doctorId: DOC_A, jalur: "RAJAL" }
    ]);
    expect(f.visits).toHaveLength(4);

    await expect(status(f, a3.id, "CANCELLED", CASHIER)).rejects.toBeInstanceOf(ForbiddenException);
    // NURSE tanpa appointments.write tidak bisa check-in, tetap bisa visit manual.
    await expect(status(f, a3.id, "CHECKED_IN", NURSE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("A11b/A14b: delete janji ber-queue/visit 409; janji legacy tanpa queue/visit terhapus", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await expect(
      f.call(f.apptController, AppointmentsController.prototype.remove, RECEPTIONIST, [
        RECEPTIONIST.localUserId, RECEPTIONIST, appt.id
      ])
    ).rejects.toThrow("Janji memiliki antrean/kunjungan dan tidak dapat dihapus — batalkan janji sebagai gantinya");
    expect(f.appointments).toHaveLength(1);
    // Janji legacy (pra-migrasi, tanpa antrean & visit) → check-in tetap membuat tepat 1 Visit.
    f.queueEntries.splice(0, f.queueEntries.length);
    const legacy = await status(f, appt.id, "CHECKED_IN");
    expect(legacy.status).toBe("IN_PROGRESS");
    expect(f.visits).toHaveLength(1);
  });

  it("A12b: setStatus/remove janji RS lain → 404 (bukan 409/200), queue RS lain tenant dulu", async () => {
    const f = makeFixture();
    const other = principal("HOSPITAL_ADMIN", ["appointments.write", "queues.write", "visits.write"], H_B);
    const appt = await book(f);
    await expect(status(f, appt.id, "CANCELLED", other)).rejects.toThrow("Appointment not found");
    await expect(
      f.call(f.apptController, AppointmentsController.prototype.remove, other, [other.localUserId, other, appt.id])
    ).rejects.toThrow("Appointment not found");
    expect(f.appointments).toHaveLength(1);
  });

  it("A12c: ADMIN_SSO lintas RS tetap ber-audit (tenant=null)", async () => {
    const f = makeFixture();
    f.appointments.push({
      id: "appt-h-b", patientId: PAT_B, doctorId: DOC_B, hospitalId: H_B,
      departmentId: DEPT_UMUM_B, scheduledAt: at("30", 9), status: "SCHEDULED"
    });
    expect((await f.appointmentsService.get("appt-h-b", ADMIN_SSO)).hospitalId).toBe(H_B);
    const appt = await book(f, ADMIN_SSO);
    expect(appt.hospitalId).toBe(H_A);
    expect(appt.queue.hospitalId).toBe(H_A);
    await status(f, appt.id, "CHECKED_IN", ADMIN_SSO);
    expect(f.visits[0].hospitalId).toBe(H_A);
    expect(f.auditRows.find((a) => a.action === "status")!.metadata.checkedInBy).toBe(ADMIN_SSO.localUserId);
  });

  it("A3b: DTO create/update menerima departmentId; update tanpa doctorId konsisten dengan dokter existing", async () => {
    const f = makeFixture();
    expect(validateSync(plainToInstance(CreateAppointmentDto, {
      patientId: PAT_A, doctorId: DOC_A, scheduledAt: inputIso("30", 9), departmentId: DEPT_UMUM_A
    }))).toHaveLength(0);
    const appt = await book(f, RECEPTIONIST, { departmentId: DEPT_UMUM_A });
    expect(appt.departmentId).toBe(DEPT_UMUM_A);
    await expect(edit(f, appt.id, { departmentId: DEPT_POLI_A })).rejects.toThrow("Departemen tidak sesuai");
    expect(validateSync(plainToInstance(UpdateAppointmentDto, { departmentId: DEPT_POLI_A }))).toHaveLength(0);
  });

  it("A11c: create visit manual dengan appointmentId terminal ditolak 400 (tidak menghidupkan janji)", async () => {
    const f = makeFixture();
    const appt = await book(f);
    await status(f, appt.id, "CANCELLED");
    await expect(
      f.call(f.visitsController, VisitsController.prototype.create, DOCTOR, [
        DOCTOR, DOCTOR.localUserId,
        { patientId: PAT_A, doctorId: DOC_A, jalur: "RAJAL", appointmentId: appt.id }
      ])
    ).rejects.toThrow("Janji temu sudah selesai/dibatalkan dan tidak dapat dibuat kunjungan");
    expect(f.visits).toHaveLength(0);
    expect(f.appointments[0].status).toBe("CANCELLED");
  });

  it("A10b: closure record tidak mengubah janji/antrean", async () => {
    const f = makeFixture();
    const appt = await book(f);
    const queueSnapshot = { ...appt.queue };
    await status(f, appt.id, "CHECKED_IN");
    await f.closureService.record(DOCTOR, f.visits[0].id, { type: "PULANG" } as any);
    expect(f.appointments[0].status).toBe("IN_PROGRESS");
    expect(f.queueEntries[0].status).toBe("IN_PROGRESS");
    expect(queueSnapshot.status).toBe("WAITING");
    expect(f.visits[0].closureType).toBe("PULANG");
  });
});

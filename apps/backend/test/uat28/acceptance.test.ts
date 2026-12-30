/**
 * UAT 28 Des 2026 — acceptance BE (SA §1–§6 + F-01..F-05 + L1/L2).
 * Runner: cd apps/backend && bun test test/uat28
 * ZERO DB nyata / ZERO PHI / ZERO dependency baru: Prisma & Audit di-fake.
 */

import "reflect-metadata";

import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "bun:test";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import {
  jakartaDayKey,
  jakartaDayWindow,
  parseJakartaInstant,
  parseQueueDate
} from "../../src/common/time/jakarta";
import type { JwtPayload } from "../../src/modules/auth/types";
import { AppointmentsService } from "../../src/modules/appointments/appointments.service";
import { CreateAppointmentDto } from "../../src/modules/appointments/dto/create-appointment.dto";
import { BillingService } from "../../src/modules/billing/billing.service";
import { DoctorsService } from "../../src/modules/doctors/doctors.service";
import { CreateDoctorDto } from "../../src/modules/doctors/dto/create-doctor.dto";
import { CreateQueueEntryDto } from "../../src/modules/queues/dto/create-queue-entry.dto";
import { QueuesService } from "../../src/modules/queues/queues.service";

const H_A = "rs-a";
const H_B = "rs-b";
const DEPT_A = "dept-a";
const DEPT_B = "dept-b";

const staffA = (): JwtPayload => ({
  sub: "staff-a",
  principalKind: "INTERNAL_STAFF",
  localUserId: "staff-a-local",
  email: "staff-a@example.local",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["*"],
  hospitalId: H_A
});
const staffB = (): JwtPayload => ({ ...staffA(), hospitalId: H_B, localUserId: "staff-b-local" });
const adminSso = (): JwtPayload => ({
  sub: "sso",
  principalKind: "ADMIN_SSO",
  localUserId: "sso-local",
  email: "sso@example.local",
  roles: [],
  permissions: ["*"]
});

function makeAudit() {
  const rows: Array<Record<string, unknown>> = [];
  return {
    rows,
    service: { create: async (data: Record<string, unknown>) => { rows.push(data); return data; } }
  };
}

// ───────────────────────── §1/§2/F-03/L2: Appointments ─────────────────────────

function makeAppointmentsFixture() {
  const audit = makeAudit();
  const patients = [
    { id: "p-a", hospitalId: H_A, mrn: "MRN000001", name: "Pasien A" },
    { id: "p-b", hospitalId: H_B, mrn: "MRN000001", name: "Pasien B" }
  ];
  const departments = [
    { id: DEPT_A, code: "UMUM", hospitalId: H_A },
    { id: "dept-a-2", code: "POLI2", hospitalId: H_A },
    { id: DEPT_B, code: "UMUM", hospitalId: H_B }
  ];
  const doctors = [
    { id: "d-a", departmentId: DEPT_A, name: "Dokter A", code: "DR001" },
    { id: "d-a2", departmentId: "dept-a-2", name: "Dokter A2", code: "DR002" },
    { id: "d-b", departmentId: DEPT_B, name: "Dokter B", code: "DR003" },
    { id: "d-nod", departmentId: null, name: "Dokter Tanpa Departemen", code: "DR004" }
  ];
  const rows: Array<Record<string, any>> = [];
  const queueRows: Array<Record<string, any>> = [];
  const visitRows: Array<Record<string, any>> = [];
  let seq = 0;
  let qSeq = 0;
  const includeRow = (row: Record<string, any>) => ({
    ...row,
    patient: patients.find((p) => p.id === row.patientId) ?? null,
    doctor: doctors.find((d) => d.id === row.doctorId) ?? null,
    department: departments.find((d) => d.id === row.departmentId) ?? null,
    visit: visitRows.find((v) => v.appointmentId === row.id) ?? null,
    queue: queueRows.find((q) => q.appointmentId === row.id) ?? null
  });
  const queueEntry = {
    aggregate: async ({ where }: any) => {
      const matching = queueRows.filter(
        (r) => r.hospitalId === where.hospitalId && r.date >= where.date.gte && r.date < where.date.lt
      );
      return { _max: { number: matching.length ? Math.max(...matching.map((m) => m.number)) : null } };
    },
    create: async ({ data }: any) => {
      const row = { id: `q-${++qSeq}`, status: "WAITING", ...data };
      queueRows.push(row);
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      let count = 0;
      for (const r of queueRows) {
        if (where.appointmentId && r.appointmentId === where.appointmentId) {
          Object.assign(r, data);
          count++;
        }
      }
      return { count };
    },
    findFirst: async ({ where }: any) => queueRows.find((r) => r.appointmentId === where.appointmentId) ?? null
  };
  const prisma = {
    patient: {
      findFirst: async ({ where }: any) =>
        patients.find((p) => p.id === where.id && (!where.hospitalId || p.hospitalId === where.hospitalId)) ?? null
    },
    doctor: {
      findFirst: async ({ where }: any) => {
        const doc = doctors.find((d) => d.id === where.id);
        if (!doc) return null;
        if (where.department?.hospitalId) {
          const dept = departments.find((x) => x.id === doc.departmentId);
          return dept?.hospitalId === where.department.hospitalId ? doc : null;
        }
        return doc;
      },
      findUnique: async ({ where }: any) => doctors.find((d) => d.id === where.id) ?? null
    },
    department: {
      findFirst: async ({ where }: any) =>
        departments.find((d) => d.id === where.id && d.hospitalId === where.hospitalId) ??
        departments.find((d) => d.code === where.code && d.hospitalId === where.hospitalId) ??
        null
    },
    appointment: {
      findFirst: async ({ where }: any) => {
        const row = rows.find((r) => r.id === where.id);
        if (!row) return null;
        if (where.hospitalId && row.hospitalId !== where.hospitalId) return null;
        if (where.doctorId && row.doctorId !== where.doctorId) return null;
        if (where.scheduledAt) {
          if (where.scheduledAt.gte && row.scheduledAt < where.scheduledAt.gte) return null;
          if (where.scheduledAt.lt && row.scheduledAt >= where.scheduledAt.lt) return null;
        }
        return includeRow(row);
      },
      findMany: async ({ where }: any) => {
        let list = rows.filter((r) => !where.hospitalId || r.hospitalId === where.hospitalId);
        if (where.doctorId) list = list.filter((r) => r.doctorId === where.doctorId);
        if (where.scheduledAt?.gte) list = list.filter((r) => r.scheduledAt >= where.scheduledAt.gte);
        if (where.scheduledAt?.lt) list = list.filter((r) => r.scheduledAt < where.scheduledAt.lt);
        return list.map(includeRow);
      },
      count: async () => rows.length,
      create: async ({ data }: any) => {
        const row = { id: `appt-${++seq}`, status: "SCHEDULED", ...data };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: any) => { rows.splice(rows.findIndex((r) => r.id === where.id), 1); return { id: where.id }; }
    },
    queueEntry,
    visit: { findFirst: async ({ where }: any) => visitRows.find((r) => r.appointmentId === where.appointmentId) ?? null },
    $transaction: async (fn: any) =>
      fn({
        $executeRaw: async () => 0,
        appointment: prisma.appointment,
        queueEntry,
        visit: { findUnique: async ({ where }: any) => visitRows.find((v) => v.appointmentId === where.appointmentId) ?? null }
      })
  };
  const context = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => DEPT_A };
  const service = new AppointmentsService(prisma as any, audit.service as any, context as any);
  return { service, rows, audit };
}

describe("§1/§2/F-03/L2 — janji temu, timezone & tenant", () => {
  it("DTO menolak scheduledAt naive; menerima offset +07:00", () => {
    const naive = plainToInstance(CreateAppointmentDto, { patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T09:00" });
    expect(validateSync(naive).some((e) => e.property === "scheduledAt")).toBe(true);
    const ok = plainToInstance(CreateAppointmentDto, {
      patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T09:00:00+07:00"
    });
    expect(validateSync(ok)).toHaveLength(0);
    expect(parseJakartaInstant("2026-12-28T09:00:00+07:00").toISOString()).toBe("2026-12-28T02:00:00.000Z");
  });

  it("create → update memperbarui scheduledAt + scheduledDate + departmentId, audit reschedule tanpa PHI", async () => {
    const f = makeAppointmentsFixture();
    const created = await f.service.create("u1", {
      patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T09:00:00+07:00"
    }, ["HOSPITAL_ADMIN"], staffA());
    expect(created.scheduledAt.toISOString()).toBe("2026-12-28T02:00:00.000Z");
    expect(created.departmentId).toBe(DEPT_A);

    const updated = await f.service.update("u1", created.id, {
      doctorId: "d-a2", scheduledAt: "2026-12-28T10:30:00+07:00"
    }, staffA());
    expect(updated.scheduledAt.toISOString()).toBe("2026-12-28T03:30:00.000Z");
    expect(updated.scheduledDate.toISOString()).toBe("2026-12-28T03:30:00.000Z");
    expect(updated.departmentId).toBe("dept-a-2");
    const reschedule = f.audit.rows.find((a) => a.action === "APPOINTMENT_RESCHEDULE");
    expect(JSON.stringify(reschedule)).not.toContain("Pasien A");
  });

  it("F-03/L2: lintas RS 404 pada get/list/update & relasi baru patientId/doctorId", async () => {
    const f = makeAppointmentsFixture();
    const created = await f.service.create("u1", {
      patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T09:00:00+07:00"
    }, ["HOSPITAL_ADMIN"], staffA());
    await expect(f.service.get(created.id, staffB())).rejects.toBeInstanceOf(NotFoundException);
    expect((await f.service.list({ page: 1, limit: 20 }, staffB())).data).toHaveLength(0);
    await expect(
      f.service.update("u2", created.id, { patientId: "p-b" }, staffA())
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      f.service.update("u2", created.id, { doctorId: "d-b" }, staffA())
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      f.service.create("u1", { patientId: "p-b", doctorId: "d-a", scheduledAt: "2026-12-28T09:00:00+07:00" }, [], staffA())
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("filter ?doctorId=&date= memakai window hari Jakarta", async () => {
    const f = makeAppointmentsFixture();
    // 05:00 WIB = 22:00Z hari sebelumnya → tetap masuk hari Jakarta 2026-12-28.
    await f.service.create("u1", { patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T05:00:00+07:00" }, [], staffA());
    const day = await f.service.list({ page: 1, limit: 20, doctorId: "d-a", date: "2026-12-28" }, staffA());
    expect(day.data).toHaveLength(1);
  });

  it("COMPLETED/CANCELLED tidak dapat di-reschedule", async () => {
    const f = makeAppointmentsFixture();
    const created = await f.service.create("u1", {
      patientId: "p-a", doctorId: "d-a", scheduledAt: "2026-12-28T09:00:00+07:00"
    }, [], staffA());
    await f.service.setStatus("u1", created.id, "COMPLETED" as any, staffA());
    await expect(
      f.service.update("u1", created.id, { scheduledAt: "2026-12-28T10:00:00+07:00" }, staffA())
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

// ───────────────────────── §2/F-02/L1: Queues & Doctors ─────────────────────────

function makeQueuesFixture() {
  const audit = makeAudit();
  const patients = [
    { id: "p-a", hospitalId: H_A },
    { id: "p-b", hospitalId: H_B }
  ];
  const departments = [
    { id: DEPT_A, code: "UMUM", hospitalId: H_A },
    { id: "dept-a-2", code: "POLI2", hospitalId: H_A },
    { id: DEPT_B, code: "UMUM", hospitalId: H_B }
  ];
  const doctors = [
    { id: "d-a", departmentId: DEPT_A },
    { id: "d-a2", departmentId: "dept-a-2" },
    { id: "d-b", departmentId: DEPT_B }
  ];
  const rows: Array<Record<string, any>> = [];
  let seq = 0;
  const lockKeys: string[] = [];
  const aggWheres: Array<Record<string, any>> = [];
  const includeRow = (row: any) => ({
    ...row,
    patient: patients.find((p) => p.id === row.patientId) ?? null,
    doctor: doctors.find((d) => d.id === row.doctorId) ?? null,
    department: departments.find((d) => d.id === row.departmentId) ?? null
  });
  const prisma = {
    patient: { findFirst: async ({ where }: any) => patients.find((p) => p.id === where.id && p.hospitalId === where.hospitalId) ?? null },
    doctor: {
      // DEV-0061: tenant dokter divalidasi di service lewat departmentId/jejak RS,
      // bukan lagi relation filter `department: { hospitalId }` yang menolak
      // dokter tanpa departemen (departmentId = null).
      findFirst: async ({ where }: any) => doctors.find((d) => d.id === where.id) ?? null
    },
    department: { findFirst: async ({ where }: any) => departments.find((d) => d.id === where.id && d.hospitalId === where.hospitalId) ?? null },
    queueEntry: {
      findFirst: async ({ where }: any) => {
        const r = rows.find((x) => x.id === where.id);
        return r && (!where.hospitalId || r.hospitalId === where.hospitalId) ? includeRow(r) : null;
      },
      findMany: async ({ where }: any) =>
        rows.filter((r) => (!where.hospitalId || r.hospitalId === where.hospitalId) && r.date >= where.date.gte && r.date < where.date.lt).map(includeRow),
      count: async ({ where }: any) => rows.filter((r) => !where.hospitalId || r.hospitalId === where.hospitalId).length,
      aggregate: async ({ where }: any) => {
        aggWheres.push(where);
        const matching = rows.filter((r) => r.hospitalId === where.hospitalId && r.date >= where.date.gte && r.date < where.date.lt);
        return { _max: { number: matching.length ? Math.max(...matching.map((m) => m.number)) : null } };
      },
      create: async ({ data }: any) => {
        const row = { id: `q-${++seq}`, status: "WAITING", ...data };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      }
    },
    $transaction: async (fn: any) => fn({
      $executeRaw: async (strings: TemplateStringsArray, key: string) => { lockKeys.push(key); return 0; },
      queueEntry: prisma.queueEntry
    })
  };
  const context = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => DEPT_A };
  const service = new QueuesService(prisma as any, audit.service as any, context as any);
  return { service, rows, lockKeys, aggWheres };
}

describe("§2/F-02/L1 — antrean hari Jakarta, lock per RS, tenant", () => {
  it("helper Jakarta: 05:00 WIB tetap hari Jakarta yang sama; window 00:00+07", () => {
    expect(jakartaDayKey("2026-12-27T22:00:00.000Z")).toBe("2026-12-28");
    const w = jakartaDayWindow("2026-12-28");
    expect(w.from.toISOString()).toBe("2026-12-27T17:00:00.000Z");
    expect(parseQueueDate("2026-12-28").toISOString()).toBe("2026-12-27T17:00:00.000Z");
    expect(() => parseQueueDate("2026-12-28T09:00")).toThrow(BadRequestException);
    const dto = plainToInstance(CreateQueueEntryDto, { patientId: "p-a", date: "2026-12-28" });
    expect(validateSync(dto)).toHaveLength(0);
  });

  it("nomor unik berurutan; lock key & aggregate sama-sama hospitalId", async () => {
    const f = makeQueuesFixture();
    const first = await f.service.create("u1", { patientId: "p-a", doctorId: "d-a", date: "2026-12-28" }, staffA());
    const second = await f.service.create("u1", { patientId: "p-a", doctorId: "d-a2", departmentId: "dept-a-2", date: "2026-12-28" }, staffA());
    expect(first.number).toBe(1);
    expect(second.number).toBe(2);
    expect(second.departmentId).toBe("dept-a-2");
    expect(f.lockKeys).toEqual(["queue:rs-a:2026-12-28", "queue:rs-a:2026-12-28"]);
    expect(f.aggWheres.every((w) => w.hospitalId === H_A)).toBe(true);
    // Entry jam 05:00 WIB muncul di dashboard hari Jakarta itu.
    const early = await f.service.create("u1", { patientId: "p-a", date: "2026-12-28T05:00:00+07:00" }, staffA());
    expect((await f.service.dashboard("2026-12-28", staffA())).some((e) => e.id === early.id)).toBe(true);
  });

  it("F-02: relasi lintas RS (patient/department/doctor) → 404; dashboard/list/get tenant-scoped", async () => {
    const f = makeQueuesFixture();
    const entry = await f.service.create("u1", { patientId: "p-a", date: "2026-12-28" }, staffA());
    await expect(f.service.create("u2", { patientId: "p-b", date: "2026-12-28" }, staffA())).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.create("u2", { patientId: "p-a", departmentId: DEPT_B, date: "2026-12-28" }, staffA())).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.create("u2", { patientId: "p-a", doctorId: "d-b", date: "2026-12-28" }, staffA())).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.get(entry.id, staffB())).rejects.toBeInstanceOf(NotFoundException);
    expect(await f.service.dashboard("2026-12-28", staffB())).toHaveLength(0);
    expect((await f.service.list({ page: 1, limit: 20 }, staffB())).data).toHaveLength(0);
  });
});

describe("L1 — GET /v1/doctors?departmentId=", () => {
  it("departemen RS lain ditolak 404 untuk internal", async () => {
    const audit = makeAudit();
    const rows = [
      { id: "d-a", code: "DR001", name: "Dokter A", departmentId: DEPT_A },
      { id: "d-null", code: "DR002", name: "Dokter Tanpa Departemen", departmentId: null }
    ];
    const departments = [
      { id: DEPT_A, hospitalId: H_A },
      { id: DEPT_B, hospitalId: H_B }
    ];
    const matchDoctor = (r: (typeof rows)[number], where: any): boolean => {
      if (!where) return true;
      if (Array.isArray(where.AND) && !where.AND.every((c: any) => matchDoctor(r, c))) return false;
      if (Array.isArray(where.OR)) {
        return where.OR.some((c: any) => !("departmentId" in c) || r.departmentId === c.departmentId);
      }
      return !("departmentId" in where) || r.departmentId === where.departmentId;
    };
    const prisma = {
      department: { findFirst: async ({ where }: any) => departments.find((d) => d.id === where.id && d.hospitalId === where.hospitalId) ?? null },
      doctor: { count: async ({ where }: any) => rows.filter((r) => matchDoctor(r, where)).length, findMany: async ({ where }: any) => rows.filter((r) => matchDoctor(r, where)) }
    };
    const service = new DoctorsService(prisma as any, audit.service as any);
    await expect(service.list({ page: 1, limit: 20, departmentId: DEPT_B }, staffA())).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.list({ page: 1, limit: 20, departmentId: DEPT_A }, staffA())).data).toHaveLength(2);
  });
});

// ───────────────────────── §3/F-01: Billing visit-options ─────────────────────────

describe("§3/F-01 — tagihan visit-options & cek RS kunjungan", () => {
  const makeBillingFixture = () => {
    const audit = makeAudit();
    const visits = [
      { id: "v-a", hospitalId: H_A, endedAt: null, invoice: null, startedAt: new Date("2026-12-28T01:00:00Z"), patient: { id: "p-a", mrn: "MRN000001", name: "Pasien A" } },
      { id: "v-a-inv", hospitalId: H_A, endedAt: null, invoice: { id: "inv-1" }, startedAt: new Date("2026-12-28T02:00:00Z"), patient: { id: "p-a", mrn: "MRN000001", name: "Pasien A" } },
      { id: "v-a-closed", hospitalId: H_A, endedAt: new Date(), invoice: null, startedAt: new Date("2026-12-28T03:00:00Z"), patient: { id: "p-a", mrn: "MRN000001", name: "Pasien A" } },
      { id: "v-b", hospitalId: H_B, endedAt: null, invoice: null, startedAt: new Date("2026-12-28T04:00:00Z"), patient: { id: "p-b", mrn: "MRN000001", name: "Pasien B" } }
    ];
    const invoices: any[] = [];
    const prisma = {
      visit: {
        findUnique: async ({ where }: any) => visits.find((v) => v.id === where.id) ?? null,
        count: async ({ where }: any) => visits.filter((v) => filterVisit(v, where)).length,
        findMany: async ({ where }: any) => visits.filter((v) => filterVisit(v, where))
      },
      billingInvoice: {
        findUnique: async ({ where }: any) => invoices.find((i) => (where.id && i.id === where.id) || (where.visitId && i.visitId === where.visitId)) ?? null,
        create: async ({ data }: any) => {
          const row = { id: `inv-${invoices.length + 1}`, ...data, items: data.items?.create ?? [] };
          invoices.push(row);
          return row;
        }
      },
      medicalRecord: { findUnique: async () => ({ id: "rme-1", status: "DRAFT" }) }
    };
    return { service: new BillingService(prisma as any, audit.service as any), audit, invoices };
  };
  const filterVisit = (v: any, where: any) => {
    if (where.hospitalId && v.hospitalId !== where.hospitalId) return false;
    if (where.endedAt === null && v.endedAt !== null) return false;
    if (where.invoice?.is === null && v.invoice !== null) return false;
    if (where.OR?.length) {
      const q = where.OR[0].patient.name.contains.toLowerCase();
      return v.patient.name.toLowerCase().includes(q) || v.patient.mrn.toLowerCase().includes(q);
    }
    return true;
  };

  it("hanya kunjungan terbuka tanpa invoice milik RS sesi + pencarian q", async () => {
    const f = makeBillingFixture();
    const options = await f.service.visitOptions({ page: 1, limit: 20 }, staffA());
    expect(options.data.map((v: any) => v.id)).toEqual(["v-a"]);
    expect(JSON.stringify(options.data)).not.toContain("complaint");
    const searched = await f.service.visitOptions({ page: 1, limit: 20, q: "MRN000001" }, staffA());
    expect(searched.data.map((v: any) => v.id)).toEqual(["v-a"]);
  });

  it("F-01: internal lintas RS → 404 pada create; ADMIN_SSO lintas RS di-audit", async () => {
    const f = makeBillingFixture();
    await expect(f.service.create("u1", "v-b", undefined, undefined, staffA())).rejects.toBeInstanceOf(NotFoundException);
    const created = await f.service.create("u1", "v-b", undefined, undefined, adminSso());
    expect(created.visitId).toBe("v-b");
    const audit = f.audit.rows.find((a) => a.action === "OTHER");
    expect(audit?.metadata).toMatchObject({ hospitalId: H_B, crossHospital: true });
  });
});

// ───────────────────────── §5: Doctors kode auto & telepon ─────────────────────────

describe("§5 — kode dokter otomatis DR+3 digit & telepon", () => {
  it("DTO menolak telepon 14 digit / huruf; input code opsional", () => {
    expect(validateSync(plainToInstance(CreateDoctorDto, { name: "Dr Fiktif", phone: "08123456789012" })).some((e) => e.property === "phone")).toBe(true);
    expect(validateSync(plainToInstance(CreateDoctorDto, { name: "Dr Fiktif", phone: "+628123456789" })).some((e) => e.property === "phone")).toBe(true);
    expect(validateSync(plainToInstance(CreateDoctorDto, { name: "Dr Fiktif", phone: "0812345678901" }))).toHaveLength(0);
  });

  it("create mengabaikan code, menghasilkan DR001/DR002 berurutan; update duplikat → 409", async () => {
    const audit = makeAudit();
    const rows: Array<Record<string, any>> = [];
    const prisma = {
      doctor: {
        findMany: async () => rows,
        findUnique: async ({ where }: any) => rows.find((r) => (where.id && r.id === where.id) || (where.code && r.code === where.code)) ?? null,
        create: async ({ data }: any) => {
          if (rows.some((r) => r.code === data.code)) throw { code: "P2002" };
          const row = { id: `doc-${rows.length + 1}`, ...data };
          rows.push(row);
          return row;
        },
        update: async ({ where, data }: any) => {
          if (data.code && rows.some((r) => r.id !== where.id && r.code === data.code)) throw { code: "P2002" };
          const row = rows.find((r) => r.id === where.id)!;
          Object.assign(row, data);
          return row;
        }
      },
      $transaction: async (fn: any) => fn({
        $executeRaw: async () => 0,
        doctor: prisma.doctor
      })
    };
    const service = new DoctorsService(prisma as any, audit.service as any);
    const d1 = await service.create("u1", { code: "MANUAL", name: "Dr Satu" });
    const d2 = await service.create("u1", { code: "MANUAL", name: "Dr Dua" });
    expect(d1.code).toBe("DR001");
    expect(d2.code).toBe("DR002");
    await expect(service.update("u1", d2.id, { code: "DR001" })).rejects.toBeInstanceOf(ConflictException);
  });
});

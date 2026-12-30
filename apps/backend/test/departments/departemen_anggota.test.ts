/**
 * SA-SIMRS-0035 / PM-SIMRS-0031 — AT-01..AT-13 + AT-R departemen & anggota.
 * Runner: cd apps/backend && bun test test/departments/departemen_anggota.test.ts
 *
 * Rantai diuji = kelas produksi ASLI:
 *   DoorResolutionGuard → PermissionsGuard → Controller → DepartmentsService → util existing
 * Prisma / SSO / InternalSession di-fake in-memory (ZERO DB, ZERO JWKS, ZERO secret, ZERO PII).
 */

import "reflect-metadata";

import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";

import { ActorId } from "../../src/common/auth/actor-id.decorator";
import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { AuditLogsService } from "../../src/modules/audit-logs/audit-logs.service";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { DepartmentsController } from "../../src/modules/departments/departments.controller";
import { DepartmentsService } from "../../src/modules/departments/departments.service";
import { resolveDepartmentId, resolveDoctorDepartmentId } from "../../src/modules/doctors/doctor-department.util";

const H_A = "rs-a";
const H_B = "rs-b";
const A1 = "dept-a1";
const A2 = "dept-a2";
const B1 = "dept-b1";
const D1 = "doc-d1";
const D2 = "doc-d2";
const D3 = "doc-d3";
const D4 = "doc-d4";
const D5 = "doc-d5";
const D6 = "doc-d6";
const S1 = "staff-s1";
const S2 = "staff-s2";
const S3 = "staff-s3";
const S4 = "staff-s4";
const S5 = "staff-s5";
const S6 = "staff-s6";

type Principal = JwtPayload;
const principal = (role: string, permissions: string[], hospitalId: string | null = H_A): Principal => ({
  sub: `sub-${role.toLowerCase()}`,
  principalKind: "INTERNAL_STAFF",
  localUserId: `local-${role.toLowerCase()}`,
  email: `${role.toLowerCase()}@example.local`,
  roles: [role],
  permissions,
  hospitalId
});
const HOSPITAL_ADMIN = principal("HOSPITAL_ADMIN", [
  "departments.read", "departments.write", "doctors.read", "users.read"
]);
const DOCTOR_ROLE = principal("DOCTOR", ["departments.read"]);
const CASHIER = principal("CASHIER", ["billing.read"]);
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

function matchValue(rowValue: unknown, cond: any): boolean {
  if (cond === undefined) return true;
  if (cond && typeof cond === "object" && !Array.isArray(cond)) {
    const opKeys = ["not", "in", "contains", "some", "AND", "OR", "NOT"];
    if (Object.keys(cond).some((k) => opKeys.includes(k))) {
      if ("not" in cond) {
        if (cond.not && typeof cond.not === "object" && "in" in cond.not) {
          return !cond.not.in.includes(rowValue);
        }
        return rowValue !== cond.not;
      }
      if ("in" in cond) return cond.in.includes(rowValue);
      if ("contains" in cond) {
        return typeof rowValue === "string" && rowValue.toLowerCase().includes(String(cond.contains).toLowerCase());
      }
      if ("some" in cond && Array.isArray(rowValue)) {
        return rowValue.some((item) => matchWhere(item, cond.some));
      }
    }
    if (rowValue && typeof rowValue === "object") return matchWhere(rowValue as Record<string, any>, cond);
  }
  return rowValue === cond;
}

function matchWhere(row: Record<string, any>, where: Record<string, any> = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "AND") return (cond as any[]).every((sub) => matchWhere(row, sub));
    if (key === "OR") return (cond as any[]).some((sub) => matchWhere(row, sub));
    if (key === "NOT") return (cond as any[]).every((sub) => !matchWhere(row, sub));
    return matchValue(row[key], cond);
  });
}

function pick(row: Record<string, any>, select?: Record<string, any>): Record<string, any> {
  if (!select) return { ...row };
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(select)) {
    if (!v) continue;
    if (Array.isArray(row[k]) && v.select) out[k] = row[k].map((item: any) => pick(item, v.select));
    else if (row[k] && typeof row[k] === "object" && v.select) out[k] = pick(row[k], v.select);
    else out[k] = row[k];
  }
  return out;
}

function paginate<T>(rows: T[], skip = 0, take?: number): T[] {
  return rows.slice(skip, take === undefined ? undefined : skip + take);
}

function makeFixture() {
  const departments = [
    { id: A1, code: "KARDIO", name: "Kardiologi", description: "Poli jantung", hospitalId: H_A },
    { id: A2, code: "POLIU", name: "Poli Umum", description: null as string | null, hospitalId: H_A },
    { id: B1, code: "IGD_B", name: "IGD RS B", description: null as string | null, hospitalId: H_B }
  ];
  const roles = {
    HA: { id: "role-ha", key: "HOSPITAL_ADMIN", name: "Admin RS" },
    SYS: { id: "role-sys", key: "SYSTEM_ADMIN", name: "System Admin" },
    NURSE: { id: "role-nurse", key: "NURSE", name: "Perawat" },
    REC: { id: "role-rec", key: "RECEPTIONIST", name: "Resepsionis" },
    PAT: { id: "role-pat", key: "PATIENT", name: "Pasien" }
  };
  const users = [
    { id: S1, name: "Staf Satu", hospitalId: H_A, departmentId: null as string | null, roles: [{ role: roles.HA }] },
    { id: S2, name: "Staf Dua", hospitalId: H_A, departmentId: A2, roles: [{ role: roles.NURSE }] },
    { id: S3, name: "Staf Tiga", hospitalId: H_B, departmentId: null as string | null, roles: [{ role: roles.NURSE }] },
    { id: S4, name: "Staf Empat", hospitalId: H_A, departmentId: A1, roles: [{ role: roles.REC }] },
    { id: S5, name: "SysAdmin", hospitalId: H_A, departmentId: null as string | null, roles: [{ role: roles.SYS }] },
    { id: S6, name: "Pasien Staf", hospitalId: H_A, departmentId: null as string | null, roles: [{ role: roles.PAT }] }
  ];
  const doctors = [
    { id: D1, code: "DR-001", name: "Dokter Satu", departmentId: null as string | null, userId: null as string | null },
    { id: D2, code: "DR-002", name: "Dokter Dua", departmentId: A1, userId: null as string | null },
    { id: D3, code: "DR-003", name: "Dokter Tiga", departmentId: B1, userId: null as string | null },
    { id: D4, code: "DR-004", name: "Dokter Empat", departmentId: null as string | null, userId: S3 },
    { id: D5, code: "DR-005", name: "Dokter Lima", departmentId: null as string | null, userId: null as string | null },
    { id: D6, code: "DR-006", name: "Dokter Enam", departmentId: A2, userId: null as string | null }
  ];
  const appointments = [
    { id: "appt-1", doctorId: D5, hospitalId: H_B, departmentId: B1, patientId: "pat-b" }
  ];
  const queueEntries: any[] = [];
  const visits: any[] = [];
  const auditRows: Array<Record<string, any>> = [];

  const withCount = (dept: Record<string, any>) => ({
    ...dept,
    _count: {
      doctors: doctors.filter((d) => d.departmentId === dept.id).length,
      users: users.filter((u) => u.departmentId === dept.id).length
    }
  });

  const department = {
    findMany: async ({ where, include, orderBy }: any = {}) => {
      let rows = departments.filter((r) => matchWhere(r, where));
      if (orderBy?.name === "asc") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name));
      return rows.map((r) => (include?._count ? withCount(r) : { ...r }));
    },
    findFirst: async ({ where, include }: any = {}) => {
      const row = departments.find((r) => matchWhere(r, where));
      return row ? (include?._count ? withCount(row) : { ...row }) : null;
    },
    findUnique: async ({ where, include }: any = {}) => {
      const row = departments.find((r) => r.id === where.id);
      return row ? (include?._count ? withCount(row) : { ...row }) : null;
    },
    create: async ({ data }: any) => {
      const row = { id: `dept-${departments.length + 1}`, ...data };
      departments.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      const row = departments.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return { ...row };
    }
  };
  const doctor = {
    findMany: async ({ where, select, orderBy, skip, take }: any = {}) => {
      let rows = doctors.filter((r) => matchWhere(r, where));
      if (orderBy?.name === "asc") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name));
      return paginate(rows, skip, take).map((r) => pick(r, select));
    },
    count: async ({ where }: any = {}) => doctors.filter((r) => matchWhere(r, where)).length,
    findFirst: async ({ where, select }: any = {}) => {
      const row = doctors.find((r) => matchWhere(r, where));
      return row ? pick(row, select) : null;
    },
    update: async ({ where, data }: any) => {
      const row = doctors.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return { ...row };
    }
  };
  const user = {
    findMany: async ({ where, select, orderBy, skip, take }: any = {}) => {
      let rows = users.filter((r) => matchWhere(r, where));
      if (orderBy?.name === "asc") rows = [...rows].sort((a, b) => a.name.localeCompare(b.name));
      return paginate(rows, skip, take).map((r) => pick(r, select));
    },
    findFirst: async ({ where, select }: any = {}) => {
      const row = users.find((r) => matchWhere(r, where));
      return row ? pick(row, select) : null;
    },
    count: async ({ where }: any = {}) => users.filter((r) => matchWhere(r, where)).length,
    update: async ({ where, data }: any) => {
      const row = users.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return { ...row };
    }
  };
  const auditLog = {
    create: async ({ data }: any) => {
      auditRows.push(data);
      return data;
    }
  };
  const prisma = {
    department,
    doctor,
    user,
    auditLog,
    appointment: {
      findFirst: async ({ where }: any = {}) => appointments.find((r) => matchWhere(r, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `appt-${appointments.length + 1}`, ...data };
        appointments.push(row);
        return row;
      }
    },
    queueEntry: {
      findFirst: async ({ where }: any = {}) => queueEntries.find((r) => matchWhere(r, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `queue-${queueEntries.length + 1}`, ...data };
        queueEntries.push(row);
        return row;
      }
    },
    visit: {
      findFirst: async ({ where }: any = {}) => visits.find((r) => matchWhere(r, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `visit-${visits.length + 1}`, ...data };
        visits.push(row);
        return row;
      }
    }
  };
  const audit = new AuditLogsService(prisma as any);
  const context = { getDefaultHospitalId: () => H_A, getDefaultDepartmentId: () => A2 } as any;
  const service = new DepartmentsService(prisma as any, context, audit);
  const controller = new DepartmentsController(service);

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
  const permissions = new PermissionsGuard(new Reflector());
  let currentPrincipal: Principal = HOSPITAL_ADMIN;

  /** DoorResolutionGuard → PermissionsGuard → controller handler ASLI. */
  async function call(controllerInstance: any, handler: Function, actor: Principal, args: any[]) {
    currentPrincipal = actor;
    const req: any = {
      headers:
        actor.principalKind === "ADMIN_SSO"
          ? { authorization: "Bearer sso-admin-test" }
          : { cookie: "simrs_staff=valid-staff-token" },
      method: "GET",
      user: undefined
    };
    const res = { headers: {} as Record<string, string>, setHeader() {}, append() {} };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
      getClass: () => controllerInstance.constructor,
      getHandler: () => handler,
      getType: () => "http",
      getArgs: () => [req, res, ...args],
      getArgByIndex: (i: number) => [req, res, ...args][i]
    } as unknown as ExecutionContext;
    await door.canActivate(ctx);
    permissions.canActivate(ctx);
    return handler.apply(controllerInstance, args);
  }

  return {
    departments, doctors, users, appointments, auditRows, prisma, service, controller, call, context,
    C: DepartmentsController
  };
}

type Fixture = ReturnType<typeof makeFixture>;

const call = (f: Fixture, method: keyof DepartmentsController, actor: Principal, args: any[]) =>
  f.call(f.controller, (DepartmentsController.prototype as any)[method], actor, args);

describe("SA-SIMRS-0035 AT-01..AT-13 + AT-R — departemen & anggota (guard produksi)", () => {
  it("AT-01: list internal mengabaikan hospitalId query; ADMIN_SSO memakai query", async () => {
    const f = makeFixture();
    const rows = await call(f, "list", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, H_B]);
    expect(rows.map((r: any) => r.id).sort()).toEqual([A1, A2]);
    const noQuery = await call(f, "list", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, undefined]);
    expect(noQuery.map((r: any) => r.id).sort()).toEqual([A1, A2]);
    const ssoRows = await call(f, "list", ADMIN_SSO, [ADMIN_SSO, H_B]);
    expect(ssoRows.map((r: any) => r.id)).toEqual([B1]);
  });

  it("AT-02: GET detail lintas RS 404 internal, 200 ADMIN_SSO", async () => {
    const f = makeFixture();
    await expect(call(f, "get", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, B1])).rejects.toBeInstanceOf(NotFoundException);
    const sso = await call(f, "get", ADMIN_SSO, [ADMIN_SSO, B1]);
    expect(sso.id).toBe(B1);
    const own = await call(f, "get", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1]);
    expect(own._count).toEqual({ doctors: 1, users: 1 });
  });

  it("AT-03: POST body hospitalId diabaikan internal; PATCH lintas RS 404", async () => {
    const f = makeFixture();
    const created = await call(f, "create", HOSPITAL_ADMIN, [
      HOSPITAL_ADMIN,
      { name: "Poli Baru", code: "POLIB", hospitalId: H_B }
    ]);
    expect(created.hospitalId).toBe(H_A);
    await expect(
      call(f, "update", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, B1, { name: "Ubah IGD B" }])
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      call(f, "candidates", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, B1, "doctor"])
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("AT-04: tambah dokter dept-NULL d1 → anggota A1 → tampil di filter ketat dokter A1", async () => {
    const f = makeFixture();
    const added = await call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "doctor", D1]);
    expect(added).toEqual({ id: D1, type: "doctor", departmentId: A1 });
    const members = await call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1]);
    expect(members.doctors.map((d: any) => d.id)).toContain(D1);
    const listed = await f.service["assertDoctorEligible"](D1, H_A);
    expect(listed.departmentId).toBe(A1);
    // Filter ketat produksi doctors.service (departmentId=A1 + L1) mengembalikan anggota A1.
    const { DoctorsService } = await import("../../src/modules/doctors/doctors.service");
    const doctorsService = new DoctorsService(f.prisma as any, f.service["audit"]);
    const filtered = await doctorsService.list({ departmentId: A1, page: 1, limit: 100 }, HOSPITAL_ADMIN);
    expect(filtered.data.map((d: any) => d.id).sort()).toEqual([D1, D2].sort());
    expect(filtered.data.map((d: any) => d.id)).not.toContain(D3);
  });

  it("AT-05: tambah staf s1 RS A ke A1 → baris tipe Staf di tabel", async () => {
    const f = makeFixture();
    const added = await call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "staff", S1]);
    expect(added.type).toBe("staff");
    const members = await call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1]);
    expect(members.staff.map((s: any) => s.id)).toContain(S1);
    expect(members.staff.find((s: any) => s.id === S1).roleKeys).toEqual(["HOSPITAL_ADMIN"]);
    expect(JSON.stringify(members)).not.toContain("@example.local");
  });

  it("AT-06: pindah departemen (s2 A2→A1, d2 A1→A2) menimpa satu kolom", async () => {
    const f = makeFixture();
    await call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "staff", S2]);
    await call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A2, "doctor", D2]);
    expect(f.users.find((u) => u.id === S2)!.departmentId).toBe(A1);
    expect(f.doctors.find((d) => d.id === D2)!.departmentId).toBe(A2);
    const a1 = await call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1]);
    const a2 = await call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A2]);
    expect(a1.staff.map((s: any) => s.id)).toContain(S2);
    expect(a2.doctors.map((d: any) => d.id)).toContain(D2);
    expect(a2.staff.map((s: any) => s.id)).not.toContain(S2);
    expect(f.auditRows.every((r) => !JSON.stringify(r).includes("@example.local"))).toBe(true);
    expect(f.auditRows[0].hospitalId).toBe(H_A);
    expect(f.auditRows[0].metadata).toEqual({ departmentId: A1, fromDepartmentId: A2, toDepartmentId: A1 });
  });

  it("AT-07: keluarkan anggota → departmentId=null; idempotent; tak mengusir dari departemen lain", async () => {
    const f = makeFixture();
    await call(f, "removeMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "staff", S4]);
    await call(f, "removeMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "doctor", D2]);
    expect(f.users.find((u) => u.id === S4)!.departmentId).toBeNull();
    expect(f.doctors.find((d) => d.id === D2)!.departmentId).toBeNull();
    const members = await call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1]);
    expect(members.doctors.map((d: any) => d.id)).not.toContain(D2);
    expect(members.staff.map((s: any) => s.id)).not.toContain(S4);
    const before = f.auditRows.length;
    await call(f, "removeMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "doctor", D2]);
    expect(f.auditRows.length).toBe(before);
    const d1Add = await call(f, "candidates", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A2, "doctor"]);
    expect(d1Add.data.map((r: any) => r.id)).toContain(D2);
  });

  it("AT-08: kandidat & PUT lintas RS / userId RS lain / jejak RS lain → 404 & tak ada perubahan", async () => {
    const f = makeFixture();
    const docs = await call(f, "candidates", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1, "doctor", "", "1", "100"]);
    const staff = await call(f, "candidates", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1, "staff", "", "1", "100"]);
    for (const blocked of [D3, D4, D5]) {
      expect(docs.data.map((r: any) => r.id)).not.toContain(blocked);
      await expect(
        call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "doctor", blocked])
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(staff.data.map((r: any) => r.id)).not.toContain(S3);
    expect(staff.data.map((r: any) => r.id)).not.toContain(S5);
    expect(staff.data.map((r: any) => r.id)).not.toContain(S6);
    expect(staff.data.map((r: any) => r.id)).toContain(S1);
    await expect(
      call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "staff", S3])
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.doctors.find((d) => d.id === D4)!.departmentId).toBeNull();
    expect(f.doctors.find((d) => d.id === D3)!.departmentId).toBe(B1);
    // type invalid → 400
    await expect(
      call(f, "candidates", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, A1, "patient"])
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "patient", S1])
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call(f, "removeMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "patient", S1])
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("AT-09: permission negatif + @ActorId fail-closed + Low-3 ADMIN_SSO targetHospitalId", async () => {
    const f = makeFixture();
    await expect(call(f, "list", CASHIER, [CASHIER])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(call(f, "members", CASHIER, [CASHIER, A1])).rejects.toBeInstanceOf(ForbiddenException);
    const readOnly = await call(f, "members", DOCTOR_ROLE, [DOCTOR_ROLE, A1]);
    expect(readOnly.id).toBe(A1);
    await expect(
      call(f, "addMember", DOCTOR_ROLE, [DOCTOR_ROLE.localUserId, DOCTOR_ROLE, A1, "doctor", D1])
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      call(f, "removeMember", DOCTOR_ROLE, [DOCTOR_ROLE.localUserId, DOCTOR_ROLE, A1, "staff", S4])
    ).rejects.toBeInstanceOf(ForbiddenException);

    class ActorProbe {
      handler(_actorId: string) {
        return _actorId;
      }
    }
    (ActorId() as any)(ActorProbe.prototype, "handler", 0);
    const meta = Reflect.getMetadata("__routeArguments__", ActorProbe, "handler") as Record<string, any>;
    const { factory } = Object.values(meta)[0];
    const noActorCtx = {
      switchToHttp: () => ({ getRequest: () => ({ user: { localUserId: undefined } }) })
    } as any;
    expect(() => factory(undefined, noActorCtx)).toThrow(UnauthorizedException);
    const okCtx = {
      switchToHttp: () => ({ getRequest: () => ({ user: { localUserId: "local-ok" } }) })
    } as any;
    expect(factory(undefined, okCtx)).toBe("local-ok");

    // ADMIN_SSO mengelola departemen RS B → acuan eligibility = RS B (Low-3).
    const ssoAdd = await call(f, "addMember", ADMIN_SSO, [ADMIN_SSO.localUserId, ADMIN_SSO, B1, "doctor", D3]);
    expect(ssoAdd.departmentId).toBe(B1);
    await expect(
      call(f, "addMember", ADMIN_SSO, [ADMIN_SSO.localUserId, ADMIN_SSO, B1, "doctor", D2])
    ).rejects.toBeInstanceOf(NotFoundException);
    const ssoAudit = f.auditRows[f.auditRows.length - 1];
    expect(ssoAudit.hospitalId).toBe(H_B);
  });

  it("AT-10/11/12/13 kontrak FE tiga modal & kartu + detail 404 rapi (statik + guard)", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (p: string) => readFileSync(new URL(`../../../frontend-vite/${p}`, import.meta.url), "utf8");
    const appts = read("src/routes/appointments.tsx");
    const queues = read("src/routes/queues.tsx");
    const visits = read("src/routes/dashboard-visits.tsx");
    const list = read("src/routes/dashboard-departments.tsx");
    const detail = read("src/routes/dashboard-departments-detail.tsx");
    const router = read("src/router.tsx");

    expect(appts).toContain('placeholder="Pilih departemen/poli"');
    expect(queues).toContain('placeholder="Pilih departemen/poli"');
    expect(visits).toContain('>Pilih departemen/poli</option>');
    expect(appts).toContain("Pilih departemen dulu");
    expect(visits).toContain("Pilih departemen dulu");
    expect(appts).not.toContain("NONE_DEPARTMENT_VALUE");
    expect(appts).toContain('value={field.value || undefined}');
    expect(queues).toContain("Otomatis (dari dokter)");
    expect(list).toContain("dept._count?.doctors ?? 0");
    expect(list).toContain("dashboard/departments/");
    expect(detail).toContain("departments.write");
    expect(router).toContain('path: "dashboard/departments/$id"');

    const f = makeFixture();
    await expect(call(f, "get", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, "dept-unknown"])).rejects.toBeInstanceOf(NotFoundException);
    await expect(call(f, "members", HOSPITAL_ADMIN, [HOSPITAL_ADMIN, B1])).rejects.toBeInstanceOf(NotFoundException);
    const listRows = await call(f, "list", HOSPITAL_ADMIN, [HOSPITAL_ADMIN]);
    expect(listRows.find((r: any) => r.id === A1)._count).toEqual({ doctors: 1, users: 1 });
  });

  it("AT-R: regresi 0064 — util resolve* tak berubah; dokter dept-NULL anggota baru ikut alur", async () => {
    const f = makeFixture();
    await call(f, "addMember", HOSPITAL_ADMIN, [HOSPITAL_ADMIN.localUserId, HOSPITAL_ADMIN, A1, "doctor", D1]);
    expect(await resolveDoctorDepartmentId(f.prisma as any, D1, H_A)).toBe(A1);
    expect(await resolveDepartmentId(f.prisma as any, f.context, undefined, A1, H_A)).toBe(A1);
    // Tanpa departmentId eksplisit & dokter keluaran (dept-NULL, tanpa jejak) → UMUM/RS sesi seperti baseline.
    expect(await resolveDoctorDepartmentId(f.prisma as any, D6, H_A)).toBe(A2);
    expect(await resolveDepartmentId(f.prisma as any, f.context, undefined, null, H_A)).toBe(A2);
    await expect(resolveDoctorDepartmentId(f.prisma as any, D5, H_A)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.appointments.length).toBe(1);
  });
});

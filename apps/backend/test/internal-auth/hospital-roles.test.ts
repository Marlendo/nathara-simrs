/**
 * SA-SIMRS-0024 / DEV-SIMRS-0038 — acceptance test HospitalRole + pembatasan peran SSO.
 *
 * Runner: `bun test apps/backend/test/internal-auth/hospital-roles.test.ts`
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & ConfigService di-FAKE (in-memory). Email fixture = domain `.invalid`.
 */

import "reflect-metadata";

import type { HttpException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { HospitalRolesService } from "../../src/modules/auth/hospital-roles.service";
import { HospitalsService } from "../../src/modules/hospitals/hospitals.service";
import { HOSPITAL_ASSIGNABLE_ROLES } from "../../src/modules/users/hospital-staff.roles";
import { UsersService } from "../../src/modules/users/users.service";
import { ensureHospitalRoleDefaults } from "../../src/shared/hospital-role/hospital-role.defaults";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

type Role = { id: string; key: string; name: string };
type HospitalRoleRow = {
  hospitalId: string;
  roleId: string;
  enabled: boolean;
  createdBy: string | null;
  updatedBy: string | null;
};

const ROLES: Role[] = [
  { id: "role-sys", key: "SYSTEM_ADMIN", name: "Admin Sistem" },
  { id: "role-admin", key: "admin", name: "Admin Legacy" },
  { id: "role-ha", key: "HOSPITAL_ADMIN", name: "Admin RS" },
  { id: "role-doctor", key: "DOCTOR", name: "Dokter" },
  { id: "role-nurse", key: "NURSE", name: "Perawat" },
  { id: "role-patient", key: "PATIENT", name: "Pasien" }
];

function codeOf(error: unknown): { status: number; code: string } {
  const http = error as HttpException;
  const response = http?.getResponse?.() as { code?: string } | string | undefined;
  return {
    status: typeof http?.getStatus === "function" ? http.getStatus() : 0,
    code: typeof response === "object" && response ? response.code ?? "" : ""
  };
}

function makeFake(initial: HospitalRoleRow[] = []) {
  const hospitalRoles: HospitalRoleRow[] = [...initial];
  const hospitals = [
    { id: "rs-a", code: "RS-A", name: "RS A", status: "ACTIVE", createdAt: new Date("2026-01-01") },
    { id: "rs-b", code: "RS-B", name: "RS B", status: "ACTIVE", createdAt: new Date("2026-01-02") }
  ];
  const audits: Array<Record<string, unknown>> = [];
  const grants = [{ userId: "u1", roleId: "role-doctor" }];
  let createdHospitalId = "";
  // [DEV-0039] Spy fallback: pastikan ADMIN_SSO TIDAK memanggil RS aktif pertama.
  let findFirstCalls = 0;

  const prisma = {
    role: {
      findMany: async ({ where }: { where?: { key?: { in?: string[] } } } = {}) =>
        where?.key?.in ? ROLES.filter((r) => where.key?.in?.includes(r.key)) : [...ROLES],
      findUnique: async ({ where }: { where: { id: string } }) => ROLES.find((r) => r.id === where.id) ?? null
    },
    hospitalRole: {
      findMany: async ({
        where
      }: {
        where?: {
          hospitalId?: string;
          enabled?: boolean;
          roleId?: { in?: string[] };
          role?: { key?: { in?: string[] } };
        };
      } = {}) =>
        hospitalRoles
          .filter(
            (row) =>
              (where?.hospitalId ? row.hospitalId === where.hospitalId : true) &&
              (where?.enabled !== undefined ? row.enabled === where.enabled : true) &&
              (where?.roleId?.in ? where.roleId.in.includes(row.roleId) : true) &&
              (where?.role?.key?.in
                ? where.role.key.in.includes(ROLES.find((role) => role.id === row.roleId)?.key ?? "")
                : true)
          )
          .map((row) => ({ ...row, role: ROLES.find((role) => role.id === row.roleId) })),
      findUnique: async ({ where }: { where: { hospitalId_roleId: { hospitalId: string; roleId: string } } }) => {
        const { hospitalId, roleId } = where.hospitalId_roleId;
        return hospitalRoles.find((r) => r.hospitalId === hospitalId && r.roleId === roleId) ?? null;
      },
      createMany: async ({ data }: { data: Array<Omit<HospitalRoleRow, "enabled">> }) => {
        let count = 0;
        for (const row of data) {
          if (!hospitalRoles.some((r) => r.hospitalId === row.hospitalId && r.roleId === row.roleId)) {
            hospitalRoles.push({ ...row, enabled: true });
            count += 1;
          }
        }
        return { count };
      },
      updateMany: async ({
        where,
        data
      }: {
        where: { hospitalId: string; roleId: string };
        data: Partial<HospitalRoleRow>;
      }) => {
        let count = 0;
        for (const row of hospitalRoles) {
          if (row.hospitalId !== where.hospitalId || row.roleId !== where.roleId) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }
    },
    userRole: {
      findMany: async ({ where }: { where: { roleId: { in: string[] }; user: { hospitalId: string } } }) =>
        grants.filter((grant) => where.roleId.in.includes(grant.roleId)),
      count: async ({ where }: { where: { roleId: string; user: { hospitalId: string } } }) =>
        grants.filter((grant) => grant.roleId === where.roleId).length
    },
    hospital: {
      findUnique: async ({ where }: { where: { code?: string; id?: string } }) =>
        hospitals.find((h) => (where.code ? h.code === where.code : h.id === where.id)) ?? null,
      findMany: async () => [...hospitals],
      findFirst: async () => {
        findFirstCalls += 1;
        return hospitals[0] ?? null;
      },
      create: async ({ data }: { data: { code: string } }) => {
        createdHospitalId = `new-${data.code.toLowerCase()}`;
        return { id: createdHospitalId, code: data.code };
      }
    },
    user: {
      findUnique: async () => null
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
  };

  return {
    prisma,
    hospitalRoles,
    hospitals,
    audits,
    grants,
    createdHospitalId: () => createdHospitalId,
    findFirstCalls: () => findFirstCalls
  };
}

const asPrisma = (fake: ReturnType<typeof makeFake>) => fake.prisma as unknown as PrismaService;
const config = { get: () => undefined } as unknown as ConfigService;
const actorA = {
  actorId: "actor-a",
  hospitalId: "rs-a",
  permissions: ["users.read", "users.write"]
};

function defaultRows(hospitalId: string): HospitalRoleRow[] {
  return ROLES.filter((r) => !["SYSTEM_ADMIN", "ADMIN"].includes(r.key.toUpperCase())).map((role) => ({
    hospitalId,
    roleId: role.id,
    enabled: true,
    createdBy: null,
    updatedBy: null
  }));
}

// ───────────────────────────── 1. Provisioning ─────────────────────────────

describe("SA-SIMRS-0024 — provisioning RS baru", () => {
  it("POST /v1/hospitals membuat HospitalRole default non-reserved dalam satu transaksi", async () => {
    const fake = makeFake();
    const context = { refreshDefaultHospital: async () => undefined } as never;
    const service = new HospitalsService(asPrisma(fake), context);

    const created = await service.create("actor-a", {
      code: "rs-c",
      name: "RS C",
      address: "Jl. Contoh",
      phone: "000",
      email: "rs-c@example.invalid"
    } as never);

    expect(created.id).toBe("new-rs-c");
    const rows = fake.hospitalRoles.filter((row) => row.hospitalId === created.id);
    expect(rows.map((row) => row.roleId).sort()).toEqual(
      ROLES.filter((r) => !["SYSTEM_ADMIN", "ADMIN"].includes(r.key.toUpperCase()))
        .map((r) => r.id)
        .sort()
    );
    expect(fake.audits.some((a) => a.action === "SETTING_UPDATE" && a.entityId === created.id)).toBe(true);
  });

  it("provisioning idempotent & TIDAK menghidupkan ulang peran yang sudah dinonaktifkan", async () => {
    const fake = makeFake(defaultRows("rs-a"));
    fake.hospitalRoles.find((row) => row.roleId === "role-doctor")!.enabled = false;
    const tx = fake.prisma;

    await ensureHospitalRoleDefaults(tx as never, "rs-a", "actor-a");
    await ensureHospitalRoleDefaults(tx as never, "rs-a", "actor-a");

    expect(fake.hospitalRoles.filter((r) => r.hospitalId === "rs-a")).toHaveLength(4);
    expect(fake.hospitalRoles.find((r) => r.roleId === "role-doctor")?.enabled).toBe(false);
  });
});

// ───────────────────────────── 2. P1 tenant-scoped ─────────────────────────────

describe("SA-SIMRS-0024 — hospital-roles internal tenant-scoped", () => {
  it("list: non-reserved RS A saja + assignable/pinned/assignedCount", async () => {
    const fake = makeFake([...defaultRows("rs-a"), ...defaultRows("rs-b")]);
    const service = new HospitalRolesService(asPrisma(fake));
    const rows = await service.list(actorA);

    expect(rows.map((row) => row.key)).toEqual(["DOCTOR", "HOSPITAL_ADMIN", "NURSE", "PATIENT"]);
    const pinned = rows.find((row) => row.key === "HOSPITAL_ADMIN")!;
    expect(pinned.pinned).toBe(true);
    expect(pinned.assignable).toBe(false);
    const doctor = rows.find((row) => row.key === "DOCTOR")!;
    expect(doctor.assignable).toBe(true);
    expect(doctor.assignedCount).toBe(1);
  });

  it("assignable-roles hanya role yang enabled di RS sesi", async () => {
    const rows = [...defaultRows("rs-a"), ...defaultRows("rs-b")];
    rows.find((r) => r.hospitalId === "rs-a" && r.roleId === "role-doctor")!.enabled = false;
    const fake = makeFake(rows);
    const users = new UsersService(asPrisma(fake), {} as never, config);

    const assignable = await users.listAssignableRoles({ hospitalId: "rs-a", permissions: ["users.read"] });
    // Fixture hanya memuat DOCTOR + NURSE dari allow-list; DOCTOR sudah disabled.
    expect(assignable.map((role) => role.key).sort()).toEqual(
      ["NURSE"].filter((key) => HOSPITAL_ASSIGNABLE_ROLES.includes(key as never))
    );
  });

  it("toggle reserved ditolak 403 role-reserved", async () => {
    const fake = makeFake(defaultRows("rs-a"));
    const service = new HospitalRolesService(asPrisma(fake));
    const result = await service.setEnabled("role-sys", false, actorA).catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 403, code: "role-reserved" });
  });

  it("toggle roleId milik RS lain → 404 role-not-found; baris RS B tidak berubah", async () => {
    const rows = [...defaultRows("rs-a"), ...defaultRows("rs-b")];
    const removedFromA = rows.findIndex((r) => r.hospitalId === "rs-a" && r.roleId === "role-nurse");
    rows.splice(removedFromA, 1);
    const fake = makeFake(rows);
    const service = new HospitalRolesService(asPrisma(fake));

    const result = await service.setEnabled("role-nurse", false, actorA).catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 404, code: "role-not-found" });
    expect(fake.hospitalRoles.find((r) => r.hospitalId === "rs-b" && r.roleId === "role-nurse")?.enabled).toBe(true);
  });

  it("HOSPITAL_ADMIN pinned tidak bisa di-disable (400)", async () => {
    const fake = makeFake(defaultRows("rs-a"));
    const service = new HospitalRolesService(asPrisma(fake));
    const result = await service.setEnabled("role-ha", false, actorA).catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 400, code: "role-pinned" });
  });

  it("disable role yang masih dipakai → 409 role-in-use", async () => {
    const fake = makeFake(defaultRows("rs-a"));
    const service = new HospitalRolesService(asPrisma(fake));
    const result = await service.setEnabled("role-doctor", false, actorA).catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 409, code: "role-in-use" });
  });

  it("toggle sukses: filter komposit + audit, RS B tidak tersentuh", async () => {
    const fake = makeFake([...defaultRows("rs-a"), ...defaultRows("rs-b")]);
    fake.grants.length = 0;
    const service = new HospitalRolesService(asPrisma(fake));

    const result = await service.setEnabled("role-doctor", false, actorA);
    expect(result).toEqual({ ok: true, enabled: false });
    expect(fake.hospitalRoles.find((r) => r.hospitalId === "rs-a" && r.roleId === "role-doctor")?.enabled).toBe(false);
    expect(fake.hospitalRoles.find((r) => r.hospitalId === "rs-b" && r.roleId === "role-doctor")?.enabled).toBe(true);
    expect(fake.audits.some((a) => a.action === "ROLE_CHANGE" && a.metadata && (a.metadata as { roleKey?: string }).roleKey === "DOCTOR")).toBe(true);
  });

  it("tanpa tenant / tanpa users.write → 403 (default deny)", async () => {
    const fake = makeFake(defaultRows("rs-a"));
    const service = new HospitalRolesService(asPrisma(fake));
    const noTenant = await service
      .setEnabled("role-doctor", true, { ...actorA, hospitalId: null })
      .catch((error: unknown) => error);
    expect(codeOf(noTenant)).toMatchObject({ status: 403, code: "tenant-missing" });
    const noPermission = await service
      .setEnabled("role-doctor", true, { ...actorA, permissions: ["users.read"] })
      .catch((error: unknown) => error);
    expect(codeOf(noPermission)).toMatchObject({ status: 403, code: "insufficient-permissions" });
  });
});

// ───────────────────────────── 3. L2 /users SSO ─────────────────────────────

describe("SA-SIMRS-0024 — pembatasan /users untuk ADMIN_SSO (L2)", () => {
  const ssoActor = {
    kind: "ADMIN_SSO",
    principalKind: "ADMIN_SSO",
    roles: ["SYSTEM_ADMIN"],
    permissions: ["users.read", "users.write"]
  } as never;

  it("POST /users menolak role klinis/reserved walau actor ADMIN_SSO", async () => {
    const fake = makeFake();
    const users = new UsersService(asPrisma(fake), {} as never, config);
    for (const roleKeys of [["DOCTOR"], ["SYSTEM_ADMIN"]]) {
      const result = await users
        .create("actor", { email: "x@example.invalid", name: "X", roleKeys, hospitalId: "rs-a" } as never, ssoActor)
        .catch((error: unknown) => error);
      expect(codeOf(result).code).toBe(roleKeys[0] === "SYSTEM_ADMIN" ? "role-reserved" : "role-not-assignable");
    }
  });

  it("PUT /users/:id menolak role klinis walau actor ADMIN_SSO", async () => {
    const fake = makeFake();
    const users = new UsersService(asPrisma(fake), {} as never, config);
    const result = await users
      .update("actor", "u1", { roleKeys: ["DOCTOR"] } as never, ssoActor)
      .catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 403, code: "role-not-assignable" });
  });

  it("POST /users dengan HOSPITAL_ADMIN tanpa hospitalId → 400 hospital-required", async () => {
    const fake = makeFake();
    const users = new UsersService(asPrisma(fake), {} as never, config);
    const result = await users
      .create("actor", { email: "x@example.invalid", name: "X", roleKeys: ["HOSPITAL_ADMIN"] } as never, ssoActor)
      .catch((error: unknown) => error);
    expect(codeOf(result)).toMatchObject({ status: 400, code: "hospital-required" });
  });
});

// ───────────────────── 4. DEV-0039 / AC-0024 — tanpa silent default ─────────────────────

describe("DEV-SIMRS-0039 — ADMIN_SSO wajib hospitalId (tanpa fallback RS aktif pertama)", () => {
  // [I2] Principal ADMIN_SSO di produksi punya `roles` KOSONG — `isSystemAdmin`
  // hanya melihat `actor.roles`, jadi penanda harus memakai `principalKind`.
  const adminSso = {
    principalKind: "ADMIN_SSO",
    roles: [],
    permissions: ["users.read", "users.write"]
  } as never;
  const internalStaff = {
    principalKind: "INTERNAL_STAFF",
    roles: [],
    permissions: ["users.read", "users.write"],
    hospitalId: "rs-b"
  } as never;

  // Fake `makeFake` sengaja TIDAK punya `user.create` (test 0038 hanya butuh
  // pembatasan role). Untuk cabang sukses, Tambah delegate minimal di sini saja.
  function makeCreatableFake() {
    const base = makeFake();
    const createdUsers: Array<Record<string, unknown>> = [];
    const prisma = {
      ...base.prisma,
      user: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          const row = createdUsers.find((u) => u.id === where.id);
          return row ? { ...row, roles: [] } : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `created-${createdUsers.length + 1}`, ...data };
          createdUsers.push(row);
          return row;
        }
      },
      userAuthToken: { create: async () => ({}) },
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
    };
    return { base, prisma, createdUsers };
  }

  it("create tanpa roleKeys & tanpa hospitalId oleh ADMIN_SSO → 400, findFirst TIDAK dipanggil", async () => {
    const { base, prisma } = makeCreatableFake();
    const users = new UsersService(prisma as unknown as PrismaService, {} as never, config);
    const result = await users
      .create("actor", { email: "x@example.invalid", name: "X" } as never, adminSso)
      .catch((error: unknown) => error);

    expect(codeOf(result)).toMatchObject({ status: 400, code: "hospital-required" });
    const payload = (result as HttpException).getResponse?.() as { message?: string } | undefined;
    expect(payload?.message).toBe("hospitalId wajib untuk ADMIN_SSO");
    expect(base.findFirstCalls()).toBe(0);
    expect(base.audits.some((a) => a.action === "USER_CREATE")).toBe(false);
  });

  it("create tanpa roleKeys tapi DENGAN hospitalId oleh ADMIN_SSO → sukses di RS eksplisit", async () => {
    const { base, prisma, createdUsers } = makeCreatableFake();
    const users = new UsersService(prisma as unknown as PrismaService, {} as never, config);
    const created = await users.create(
      "actor",
      { email: "y@example.invalid", name: "Y", hospitalId: "rs-b" } as never,
      adminSso
    );
    expect(created.id).toBeString();
    expect(createdUsers[0]?.hospitalId).toBe("rs-b");
    expect(base.findFirstCalls()).toBe(0);
  });

  it("create tanpa roleKeys oleh INTERNAL_STAFF → tetap tenant dari sesi (non-admin, regresi 0038)", async () => {
    const { prisma, createdUsers } = makeCreatableFake();
    const users = new UsersService(prisma as unknown as PrismaService, {} as never, config);
    await users.create("actor", { email: "z@example.invalid", name: "Z" } as never, internalStaff);
    expect(createdUsers[0]?.hospitalId).toBe("rs-b");
  });
});

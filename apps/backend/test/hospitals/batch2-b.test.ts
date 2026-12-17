/**
 * Batch 2 item B — acceptance test manajemen RS + assign hospitalId.
 * Runner: bun test apps/backend/test/hospitals
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & AuditLogsService DI-FAKE (in-memory). Email fixture = contoh lokal.
 */

import "reflect-metadata";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException
} from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { CreateHospitalDto } from "../../src/modules/hospitals/dto/create-hospital.dto";
import { UpdateHospitalDto } from "../../src/modules/hospitals/dto/update-hospital.dto";
import { HospitalsService } from "../../src/modules/hospitals/hospitals.service";
import { UsersService } from "../../src/modules/users/users.service";
import { HospitalContextService } from "../../src/shared/context/hospital-context.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type Hospital = {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string | null;
  status: "ACTIVE" | "INACTIVE";
  settings: unknown;
  createdAt: Date;
  updatedAt: Date;
};
type User = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  supabaseSub: string | null;
  roles: { role: { key: string } }[];
};
type Session = { id: string; userId: string; revokedAt: Date | null };

function makeFake() {
  const hospitals: Hospital[] = [];
  const users: User[] = [];
  const sessions: Session[] = [];
  const audits: Record<string, unknown>[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const prisma = {
    hospital: {
      findUnique: async ({ where }: { where: { id?: string; code?: string } }) =>
        hospitals.find((h) => (where.id && h.id === where.id) || (where.code && h.code === where.code)) ?? null,
      findFirst: async ({ where }: { where: { status: string }; orderBy?: unknown }) =>
        hospitals.find((h) => h.status === where.status) ?? null,
      findMany: async ({ select }: { select?: Record<string, boolean> } = {}) =>
        hospitals.map((h) => project(h, select)),
      create: async ({ data, select }: { data: Record<string, unknown>; select?: Record<string, boolean> }) => {
        const row: Hospital = {
          id: nextId("hosp"),
          code: String(data.code),
          name: String(data.name),
          address: String(data.address),
          phone: String(data.phone),
          email: String(data.email),
          logoUrl: (data.logoUrl as string | null | undefined) ?? null,
          status: (data.status as Hospital["status"]) ?? "ACTIVE",
          settings: (data.settings as unknown) ?? null,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        hospitals.push(row);
        return project(row, select);
      },
      update: async ({
        where,
        data,
        select
      }: {
        where: { id: string };
        data: Record<string, unknown>;
        select?: Record<string, boolean>;
      }) => {
        const row = hospitals.find((h) => h.id === where.id);
        if (!row) throw new Error("hospital-not-found");
        Object.assign(row, data);
        return project(row, select);
      }
    },
    department: {
      findFirst: async () => null
    },
    user: {
      findUnique: async ({
        where,
        select
      }: {
        where: { id?: string; email?: string };
        select?: Record<string, boolean>;
        include?: unknown;
      }) => {
        const row = users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email));
        return row ? project(row, select) : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
        const row = users.find((u) => u.id === where.id);
        if (!row) throw new Error("user-not-found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async () => ({ count: 0 })
    },
    userSession: {
      updateMany: async ({
        where,
        data
      }: {
        where: { userId?: string; revokedAt?: null };
        data: Partial<Session>;
      }) => {
        let count = 0;
        for (const session of sessions) {
          if (where.userId && session.userId !== where.userId) continue;
          if (where.revokedAt === null && session.revokedAt !== null) continue;
          Object.assign(session, data);
          count += 1;
        }
        return { count };
      }
    },
    userRole: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 })
    },
    role: {
      findMany: async () => []
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
  };

  return { prisma, hospitals, users, sessions, audits, nextId };
}

function project<T extends object>(row: T, select?: Record<string, boolean>): Partial<T> {
  if (!select) return row;
  const result: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) result[key] = (row as Record<string, unknown>)[key];
  }
  return result as Partial<T>;
}

const ssoActor = (): JwtPayload => ({
  sub: "sub-example",
  principalKind: "ADMIN_SSO",
  email: "admin@example.local",
  roles: [],
  permissions: ["*"]
});

const internalActor = (hospitalId: string): JwtPayload => ({
  sub: "internal-example",
  principalKind: "INTERNAL_STAFF",
  email: "staff@example.local",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["users.write"],
  hospitalId
});

const validHospital = {
  code: "rs-b",
  name: "RS Contoh B",
  address: "Jl. Contoh No. 12",
  phone: "02155551234",
  email: "rs@example.local"
};

// ─────────────────────────────────── tests ────────────────────────────────────

describe("Batch 2 / B — POST & PATCH /v1/hospitals", () => {
  it("B-T01: create sukses, code dinormalisasi UPPERCASE, audit actorId lokal, settings tidak bocor", async () => {
    const fake = makeFake();
    const context = new HospitalContextService(fake.prisma as unknown as PrismaService);
    const service = new HospitalsService(fake.prisma as unknown as PrismaService, context);

    const dto = plainToInstance(CreateHospitalDto, validHospital);
    expect(validateSync(dto)).toHaveLength(0);
    const created = await service.create("local-admin-1", dto);

    expect(created.code).toBe("RS-B");
    expect((created as Record<string, unknown>).settings).toBeUndefined();
    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "SETTING_UPDATE",
      module: "HOSPITAL",
      entity: "Hospital",
      entityId: created.id,
      actorId: "local-admin-1"
    });
  });

  it("B-T02/T03: duplikat kode → 409; email/telepon invalid → 400 (tidak ada row)", async () => {
    const fake = makeFake();
    const context = new HospitalContextService(fake.prisma as unknown as PrismaService);
    const service = new HospitalsService(fake.prisma as unknown as PrismaService, context);
    await service.create("local-admin-1", plainToInstance(CreateHospitalDto, validHospital));

    await expect(service.create("local-admin-1", plainToInstance(CreateHospitalDto, validHospital))).rejects.toBeInstanceOf(
      ConflictException
    );

    const invalid = plainToInstance(CreateHospitalDto, { ...validHospital, code: "RS-C", email: "bukan-email" });
    expect(validateSync(invalid).length).toBeGreaterThan(0);
    expect(fake.hospitals).toHaveLength(1);
  });

  it("B-T04: PATCH mengubah field, code tidak berubah, audit mencatat fields", async () => {
    const fake = makeFake();
    const context = new HospitalContextService(fake.prisma as unknown as PrismaService);
    const service = new HospitalsService(fake.prisma as unknown as PrismaService, context);
    const created = await service.create("local-admin-1", plainToInstance(CreateHospitalDto, validHospital));

    const dto = plainToInstance(UpdateHospitalDto, { name: "RS Contoh B Uk" });
    expect(validateSync(dto)).toHaveLength(0);
    const updated = await service.update("local-admin-1", created.id, dto);
    expect(updated.name).toBe("RS Contoh B Uk");
    expect(updated.code).toBe("RS-B");
    expect(fake.audits[1]).toMatchObject({ metadata: { op: "update", fields: ["name"] } });

    // whitelist + forbidNonWhitelisted global pipe menolak `code` di PATCH
    // (service tidak pernah menerima field tersebut).
    const withCode = plainToInstance(UpdateHospitalDto, { code: "RS-X" });
    expect(validateSync(withCode, { whitelist: true, forbidNonWhitelisted: true }).length).toBeGreaterThan(0);
    expect(fake.hospitals[0]?.code).toBe("RS-B");
  });

  it("B-T11: RS pertama dibuat saat DB kosong → default cache langsung tersedia tanpa restart", async () => {
    const fake = makeFake();
    const context = new HospitalContextService(fake.prisma as unknown as PrismaService);
    await context.onModuleInit();
    expect(() => context.getDefaultHospitalId()).toThrow();
    const service = new HospitalsService(fake.prisma as unknown as PrismaService, context);
    const created = await service.create("local-admin-1", plainToInstance(CreateHospitalDto, validHospital));
    expect(context.getDefaultHospitalId()).toBe(created.id);
  });

  it("B-T04: PATCH ke id tidak ditemukan → 404", async () => {
    const fake = makeFake();
    const context = new HospitalContextService(fake.prisma as unknown as PrismaService);
    const service = new HospitalsService(fake.prisma as unknown as PrismaService, context);
    await expect(service.update("local-admin-1", "hosp-tidak-ada", new UpdateHospitalDto())).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it("B-T05: principal internal tanpa hospitals.write → 403 dari PermissionsGuard", () => {
    const guard = new PermissionsGuard({
      getAllAndOverride: () => ["hospitals.write"]
    } as unknown as Reflector);
    const context = (user: unknown) => ({
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ user }) })
    });
    let denied: unknown;
    try {
      guard.canActivate(context(internalActor("hosp-a")) as never);
    } catch (error) {
      denied = error;
    }
    expect(denied).toBeInstanceOf(ForbiddenException);
    // Guard kanonis short-circuit HANYA untuk penanda SSO + role/scope exact.
    expect(
      guard.canActivate(
        context({ ...ssoActor(), role: "admin", scope: "SIMRS" }) as never
      )
    ).toBe(true);
  });
});

describe("Batch 2 / K7 — PUT /v1/users/:id hospitalId", () => {
  function seed() {
    const fake = makeFake();
    fake.users.push({
      id: "user-1",
      email: "staff@example.local",
      name: "Staf Contoh",
      status: "ACTIVE",
      hospitalId: "hosp-a",
      departmentId: null,
      supabaseSub: null,
      roles: [{ role: { key: "HOSPITAL_ADMIN" } }]
    });
    fake.hospitals.push({
      id: "hosp-a", code: "RS-A", name: "RS A", address: "Jl. A", phone: "02111111111",
      email: "a@example.local", logoUrl: null, status: "ACTIVE", settings: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    fake.hospitals.push({
      id: "hosp-b", code: "RS-B", name: "RS B", address: "Jl. B", phone: "02222222222",
      email: "b@example.local", logoUrl: null, status: "ACTIVE", settings: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    fake.sessions.push({ id: "ses-1", userId: "user-1", revokedAt: null });
    fake.sessions.push({ id: "ses-2", userId: "user-1", revokedAt: null });
    const audit = { create: async (input: Record<string, unknown>) => { fake.audits.push(input); return input; } };
    const service = new UsersService(
      fake.prisma as unknown as PrismaService,
      audit as never
    );
    return { fake, service };
  }

  it("B-T06: ADMIN_SSO memindahkan RS → tersimpan, semua sesi dicabut, audit from/to", async () => {
    const { fake, service } = seed();
    const result = await service.update("local-admin-1", "user-1", { hospitalId: "hosp-b" }, ssoActor());
    expect(result).toBeDefined();
    expect(fake.users[0]?.hospitalId).toBe("hosp-b");
    expect(fake.sessions.every((s) => s.revokedAt !== null)).toBe(true);
    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "USER_UPDATE",
      entity: "User",
      entityId: "user-1",
      actorId: "local-admin-1",
      metadata: { changed: ["hospitalId"], from: "hosp-a", to: "hosp-b", revokedSessions: 2 }
    });
  });

  it("B-T07: principal internal mengirim hospitalId → 403, RS tidak berubah", async () => {
    const { fake, service } = seed();
    await expect(service.update("local-staff-1", "user-1", { hospitalId: "hosp-b" }, internalActor("hosp-a"))).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(fake.users[0]?.hospitalId).toBe("hosp-a");
    expect(fake.sessions.every((s) => s.revokedAt === null)).toBe(true);
  });

  it("B-T08: RS tidak dikenal / INACTIVE → 400", async () => {
    const { service } = seed();
    await expect(service.update("local-admin-1", "user-1", { hospitalId: "hosp-xyz" }, ssoActor())).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it("B-T09: akun SSO (supabaseSub != null) tidak boleh di-assign RS → 400", async () => {
    const { fake, service } = seed();
    if (fake.users[0]) fake.users[0].supabaseSub = "sub-example";
    await expect(service.update("local-admin-1", "user-1", { hospitalId: "hosp-b" }, ssoActor())).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(fake.users[0]?.hospitalId).toBe("hosp-a");
  });

  it("update biasa (tanpa hospitalId) tetap jalan untuk principal internal", async () => {
    const { fake, service } = seed();
    await service.update("local-staff-1", "user-1", { name: "Staf Diubah" }, internalActor("hosp-a"));
    expect(fake.users[0]?.name).toBe("Staf Diubah");
    expect(fake.users[0]?.hospitalId).toBe("hosp-a");
  });
});

/**
 * SA-SIMRS-0027 / DEV-0045 — acceptance test profil RS pintu internal.
 * Runner: `bun test apps/backend/test/internal-auth/hospital-profile.test.ts`
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & Config di-FAKE (in-memory); email contoh domain `.invalid`.
 * Cakupan AT-BE-01..10 + F-1..F-5 (tenant sesi, 403 penuh, whitelist 4 field,
 * trim sebelum validasi, CSRF double-submit, audit transaksional, throttle).
 */

import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "bun:test";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import { ActorId } from "../../src/common/auth/actor-id.decorator";
import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { CsrfGuard } from "../../src/modules/auth/csrf.guard";
import { InternalAuthController } from "../../src/modules/auth/internal-auth.controller";
import { authError } from "../../src/modules/auth/internal-auth.errors";
import { INTERNAL_CSRF_COOKIE, internalCsrfCookieHeader } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import type { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import { RequireHospitalAdminGuard } from "../../src/modules/auth/require-hospital-admin.guard";
import { InternalUpdateHospitalDto } from "../../src/modules/hospitals/dto/internal-update-hospital.dto";
import { HospitalsService } from "../../src/modules/hospitals/hospitals.service";
import { HospitalContextService } from "../../src/shared/context/hospital-context.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type HospitalRow = {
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

function project<T extends object>(row: T, select?: Record<string, boolean>): Partial<T> {
  if (!select) return row;
  const result: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) result[key] = (row as Record<string, unknown>)[key];
  }
  return result as Partial<T>;
}

function makeFake() {
  const hospitals: HospitalRow[] = [
    {
      id: "rs-a",
      code: "RS-A",
      name: "RS Contoh A",
      address: "Jl. Contoh A No. 10",
      phone: "02155551000",
      email: "rs-a@example.invalid",
      logoUrl: "https://example.invalid/logo-a.png",
      status: "ACTIVE",
      settings: { maintenance: false },
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      id: "rs-b",
      code: "RS-B",
      name: "RS Contoh B",
      address: "Jl. Contoh B No. 20",
      phone: "02255552000",
      email: "rs-b@example.invalid",
      logoUrl: "https://example.invalid/logo-b.png",
      status: "INACTIVE",
      settings: { maintenance: true },
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z")
    }
  ];
  const audits: Record<string, unknown>[] = [];
  let transactionDepth = 0;
  let auditInSameTransaction = false;

  const prisma = {
    hospital: {
      findUnique: async ({ where, select }: { where: { id: string }; select?: Record<string, boolean> }) => {
        const row = hospitals.find((h) => h.id === where.id);
        return row ? project(row, select) : null;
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
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (transactionDepth > 0) auditInSameTransaction = true;
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      transactionDepth += 1;
      try {
        return await fn(prisma);
      } finally {
        transactionDepth -= 1;
      }
    }
  } as unknown as PrismaService;

  const service = new HospitalsService(prisma, {} as HospitalContextService);
  return { prisma, service, hospitals, audits, get auditInSameTransaction() { return auditInSameTransaction; } };
}

function controllerWith(service: HospitalsService) {
  return new InternalAuthController(
    {} as InternalSessionService,
    {} as never,
    {} as never,
    {} as never,
    service
  );
}

function dtoOf(input: Record<string, unknown>) {
  const instance = plainToInstance(InternalUpdateHospitalDto, input);
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  return { instance, errors };
}

function principalRequest(overrides: Record<string, unknown> = {}) {
  return {
    user: {
      kind: "INTERNAL_STAFF",
      userId: "local-user-a",
      localUserId: "local-user-a",
      roles: ["HOSPITAL_ADMIN"],
      permissions: ["hospitals.read"],
      hospitalId: "rs-a"
    },
    headers: {
      origin: "https://simrs.nathara.ac.id",
      cookie: internalCsrfCookieHeader("csrf-token-contoh", 3600),
      "x-csrf-token": "csrf-token-contoh"
    },
    ...overrides
  } as never;
}

function guardContext(user: unknown) {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }), getResponse: () => ({}) })
  } as never;
}

async function expectAuthError(promise: Promise<unknown>, status: number, code: string) {
  try {
    await promise;
    throw new Error("expected rejection");
  } catch (error) {
    const e = error as { status?: number; getResponse?: () => { code?: string } };
    expect(e.status).toBe(status);
    expect(e.getResponse?.().code).toBe(code);
  }
}

// ───────────────────────────── AT-BE-01 / 07 / 10 ─────────────────────────────

describe("SA-0027 — GET profil RS milik sesi", () => {
  it("AT-BE-01: mengembalikan RS sesi saja (dua RS di fake)", async () => {
    const fake = makeFake();
    const result = await controllerWith(fake.service).getHospitalProfile(principalRequest());
    expect(result).toEqual({
      id: "rs-a",
      code: "RS-A",
      name: "RS Contoh A",
      address: "Jl. Contoh A No. 10",
      phone: "02155551000",
      email: "rs-a@example.invalid"
    });
  });

  it("AT-BE-07: allow-list 6 field — tanpa settings/status/logoUrl/timestamp/PII user", async () => {
    const fake = makeFake();
    const result = await controllerWith(fake.service).getHospitalProfile(principalRequest());
    expect(Object.keys(result).sort()).toEqual(["address", "code", "email", "id", "name", "phone"]);
    const payload = JSON.stringify(result);
    for (const banned of ["settings", "status", "logoUrl", "createdAt", "updatedAt", "passwordHash", "supabaseSub", "maintenance"]) {
      expect(payload.includes(banned)).toBe(false);
    }
  });

  it("AT-BE-10: RS sesi tidak ditemukan → 404 Hospital not found", async () => {
    const fake = makeFake();
    const req = principalRequest({ user: { hospitalId: "rs-hilang", roles: ["HOSPITAL_ADMIN"] } });
    await expect(controllerWith(fake.service).getHospitalProfile(req)).rejects.toMatchObject({ status: 404 });
  });

  it("AT-BE-03: hospitalId null → 403 tenant-missing", async () => {
    const fake = makeFake();
    const req = principalRequest({ user: { hospitalId: null, roles: ["HOSPITAL_ADMIN"] } });
    await expectAuthError(
      Promise.resolve().then(() => controllerWith(fake.service).getHospitalProfile(req)),
      403,
      "tenant-missing"
    );
  });
});

// ───────────────────────────── AT-BE-02 / 09 ─────────────────────────────

describe("SA-0027 / sec F-2 — 403 penuh non-HOSPITAL_ADMIN", () => {
  const roleGuard = new RequireHospitalAdminGuard();
  const permGuard = new PermissionsGuard({ getAllAndOverride: () => ["hospitals.read"] } as never);

  it("AT-BE-02: staff tanpa hospitals.read → 403 dari PermissionsGuard", () => {
    expect(() =>
      permGuard.canActivate(guardContext({ kind: "INTERNAL_STAFF", roles: ["DOCTOR"], permissions: ["patients.read"] }))
    ).toThrow(ForbiddenException);
  });

  it("AT-BE-02: DOCTOR dengan hospitals.read → 403 insufficient-permissions dari guard role", async () => {
    expect(() =>
      roleGuard.canActivate(guardContext({ roles: ["DOCTOR"], permissions: ["hospitals.read"] }))
    ).toThrow(authError.insufficientPermissions());
    await expectAuthError(
      Promise.resolve().then(() => roleGuard.canActivate(guardContext({ roles: [] }))),
      403,
      "insufficient-permissions"
    );
  });

  it("AT-BE-02: HOSPITAL_ADMIN dengan hospitals.read lolos kedua guard", () => {
    const user = {
      kind: "INTERNAL_STAFF",
      roles: ["HOSPITAL_ADMIN"],
      permissions: ["hospitals.read"],
      hospitalId: "rs-a"
    };
    expect(permGuard.canActivate(guardContext(user))).toBe(true);
    expect(roleGuard.canActivate(guardContext(user))).toBe(true);
  });

  it("AT-BE-09: ADMIN_SSO / Bearer / cookie simrs_sso ditolak pintu internal → 401", async () => {
    const guard = new InternalSessionGuard({} as InternalSessionService, {
      getAllAndOverride: () => undefined
    } as never);
    const ctx = (headers: Record<string, string>) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ headers }), getResponse: () => ({}) }),
        getHandler: () => undefined,
        getClass: () => undefined
      }) as never;
    await expect(guard.canActivate(ctx({ cookie: "simrs_sso=abc" }))).rejects.toMatchObject({ status: 401 });
    await expect(guard.canActivate(ctx({ authorization: "Bearer abc" }))).rejects.toMatchObject({ status: 401 });
  });
});

// ───────────────────────────── AT-BE-04 / 05 / 06 ─────────────────────────────

describe("SA-0027 — PATCH 4 field, trim, whitelist, audit", () => {
  it("AT-BE-04: trim + ubah 4 field RS sesi; RS lain utuh; audit transaksional actorId+hospitalId+fields", async () => {
    const fake = makeFake();
    const { instance, errors } = dtoOf({
      name: "  RS Contoh A Baru  ",
      address: "  Jl. Contoh A No. 99  ",
      phone: "  02155559999  ",
      email: "  baru@example.invalid  "
    });
    expect(errors).toHaveLength(0);

    const result = await controllerWith(fake.service).updateHospitalProfile(instance, "local-user-a", principalRequest());
    expect(result).toEqual({
      id: "rs-a",
      code: "RS-A",
      name: "RS Contoh A Baru",
      address: "Jl. Contoh A No. 99",
      phone: "02155559999",
      email: "baru@example.invalid"
    });
    expect(fake.hospitals[1]).toMatchObject({ name: "RS Contoh B", code: "RS-B", status: "INACTIVE" });
    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0]).toMatchObject({
      action: "SETTING_UPDATE",
      module: "HOSPITAL",
      entity: "Hospital",
      entityId: "rs-a",
      actorId: "local-user-a",
      hospitalId: "rs-a",
      metadata: { op: "update", fields: ["name", "address", "phone", "email"] }
    });
    expect(JSON.stringify(fake.audits[0])).not.toContain("Jl. Contoh A No. 99");
    expect(fake.auditInSameTransaction).toBe(true);
  });

  it("AT-BE-05: body id/hospitalId/code/status/settings/logoUrl → 400 (whitelist)", async () => {
    for (const field of ["id", "hospitalId", "code", "status", "settings", "logoUrl", "createdAt", "updatedAt"]) {
      const { errors } = dtoOf({ name: "RS Valid", [field]: "nilai-asing" });
      expect(errors.length, field).toBeGreaterThan(0);
    }
    const fake = makeFake();
    const { instance } = dtoOf({ name: "RS Contoh A Uk" });
    await controllerWith(fake.service).updateHospitalProfile(instance, "local-user-a", principalRequest());
    expect(fake.hospitals[0]).toMatchObject({ code: "RS-A", status: "ACTIVE", settings: { maintenance: false } });
  });

  it("AT-BE-06 + F-4: email/telepon invalid, spasi saja, nama pendek, body kosong → 400 tanpa perubahan", () => {
    const invalidInputs = [
      { email: "bukan-email" },
      { phone: "abc-def-ghijkl" },
      { phone: "        " }, // 8 spasi: lolos @MinLength/@Matches lama, ditolak trim+8 digit
      { name: "  Ab  " },
      { address: "   " },
      { name: "a".repeat(121) }
    ];
    for (const input of invalidInputs) {
      expect(dtoOf(input).errors.length, JSON.stringify(input)).toBeGreaterThan(0);
    }
    const fake = makeFake();
    expect(() =>
      controllerWith(fake.service).updateHospitalProfile(new InternalUpdateHospitalDto(), "local-user-a", principalRequest())
    ).toThrow(authError.validationFailed("Tidak ada perubahan"));
    expect(fake.hospitals[0]?.name).toBe("RS Contoh A");
    expect(fake.audits).toHaveLength(0);
  });

  it("F-3: updateTenantProfile tidak pernah menulis status/settings/logoUrl walau DTO dimutasi paksa", async () => {
    const fake = makeFake();
    const dto = plainToInstance(InternalUpdateHospitalDto, { name: "RS A Diubah" });
    Object.assign(dto, { status: "INACTIVE", logoUrl: "https://evil.invalid/x", code: "HACK" });
    await fake.service.updateTenantProfile("local-user-a", "rs-a", dto);
    expect(fake.hospitals[0]).toMatchObject({
      code: "RS-A",
      status: "ACTIVE",
      logoUrl: "https://example.invalid/logo-a.png",
      settings: { maintenance: false },
      name: "RS A Diubah"
    });
  });
});

// ───────────────────────────── AT-BE-08 / F-5 ─────────────────────────────

describe("SA-0027 / sec F-5 — CSRF double-submit wajib pada PATCH", () => {
  it("AT-BE-08: tanpa cookie simrs_staff → 401 (CsrfGuard tidak menggantikan auth)", () => {
    const guard = new InternalSessionGuard({} as InternalSessionService, {
      getAllAndOverride: () => undefined
    } as never);
    expect(() =>
      guard.canActivate({
        switchToHttp: () => ({ getRequest: () => ({ headers: {} }), getResponse: () => ({}) }),
        getHandler: () => undefined,
        getClass: () => undefined
      } as never)
    ).toThrow();
  });

  it("F-5: CsrfGuard tolak token tidak cocok (400 csrf-invalid) & origin asing (403 csrf-origin)", () => {
    const guard = new CsrfGuard({ get: () => "https://simrs.nathara.ac.id" } as never);
    const ctx = (headers: Record<string, string>) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ method: "PATCH", headers }) }),
        getHandler: () => undefined,
        getClass: () => undefined
      }) as never;
    expect(() =>
      guard.canActivate(
        ctx({ cookie: internalCsrfCookieHeader("token-satu", 3600), "x-csrf-token": "token-dua", origin: "https://simrs.nathara.ac.id" })
      )
    ).toThrow(authError.csrfInvalid());
    expect(() =>
      guard.canActivate(
        ctx({ cookie: internalCsrfCookieHeader("token-satu", 3600), "x-csrf-token": "token-satu", origin: "https://asing.invalid" })
      )
    ).toThrow(authError.csrfOrigin());
  });

  it("F-5: handler menolak bila cookie CSRF atau header X-CSRF-Token absen (pass-through CsrfGuard)", () => {
    const fake = makeFake();
    const controller = controllerWith(fake.service);
    const { instance } = dtoOf({ name: "RS Contoh A Uk" });
    const noCookie = principalRequest({ headers: { origin: "https://simrs.nathara.ac.id", "x-csrf-token": "abc" } });
    const noHeader = principalRequest({ headers: { origin: "https://simrs.nathara.ac.id", cookie: internalCsrfCookieHeader("abc", 3600) } });
    expect(() => controller.updateHospitalProfile(instance, "local-user-a", noCookie)).toThrow(authError.csrfInvalid());
    expect(() => controller.updateHospitalProfile(instance, "local-user-a", noHeader)).toThrow(authError.csrfInvalid());
    expect(fake.hospitals[0]?.name).toBe("RS Contoh A");
  });
});

// ───────────────────────────── wiring / kontrak statis ─────────────────────────────

const BE_SRC = join(import.meta.dir, "../../src");
const read = (path: string) => readFileSync(path, "utf8");

describe("SA-0027 — wiring guard, throttle, audit & actorId", () => {
  const controller = read(join(BE_SRC, "modules/auth/internal-auth.controller.ts"));
  const authModule = read(join(BE_SRC, "modules/auth/auth.module.ts"));
  const service = read(join(BE_SRC, "modules/hospitals/hospitals.service.ts"));

  it("GET hospital: guard internal + hospitals.read + role assertion, tanpa parameter tenant", () => {
    const idx = controller.indexOf('@Get("hospital")');
    expect(idx).toBeGreaterThan(-1);
    const block = controller.slice(idx, idx + 650);
    expect(block).toContain("@SkipThrottle({ login: true })");
    expect(block).toContain("@UseGuards(InternalSessionGuard, PermissionsGuard, RequireHospitalAdminGuard)");
    expect(block).toContain('@RequirePermissions("hospitals.read")');
    expect(block).toContain('@InternalAudience("staff")');
    expect(block).not.toContain("@Param");
    expect(block).not.toContain("@Query");
  });

  it("PATCH hospital: guard + CSRF + throttle 20/menit + @ActorId", () => {
    const idx = controller.indexOf('@Patch("hospital")');
    expect(idx).toBeGreaterThan(-1);
    const block = controller.slice(idx, idx + 1400);
    expect(block).toContain("@SkipThrottle({ login: true })");
    expect(block).toContain('@Throttle({ long: { limit: 20, ttl: 60000 } })');
    expect(block).toContain("@UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)");
    expect(block).toContain('@RequirePermissions("hospitals.read")');
    expect(block).toContain('@InternalAudience("staff")');
    expect(block).toContain("@ActorId() actorId");
    expect(block).toContain("updateTenantProfile(actorId, req.user.hospitalId, dto)");
  });

  it("F-3: tidak reuse HospitalsService.update; audit di $transaction dengan hospitalId", () => {
    expect(service).toContain("async getTenantProfile(hospitalId: string)");
    expect(service).toContain("async updateTenantProfile(actorId: string | undefined, hospitalId: string");
    expect(service).toContain("TENANT_PROFILE_SELECT");
    expect(authModule).toContain("HospitalsModule");
    expect(authModule).toContain("RequireHospitalAdminGuard");
    expect(ActorId).toBeDefined();
    expect(INTERNAL_CSRF_COOKIE).toBe("simrs_csrf");
  });
});

/**
 * DEV-SIMRS-0060 — integrasi guard + matriks Fase 7 untuk `GET /billing/visit-options`.
 * Runner: bun test apps/backend/test/uat28/visit_options_matrix.test.ts
 *
 * Rantai yang diuji = kelas produksi ASLI (bukan service langsung):
 *   DoorResolutionGuard → PermissionsGuard → ClinicalAccessInterceptor
 *     → ClinicalAccessService.authorize (resolver matriks yang sama dengan produksi)
 *     → BillingController.visitOptions → BillingService.visitOptions
 * Metadata route diambil dari decorator Nest asli pada BillingController
 * (`routeKey(new Reflector(), ...)`), sehingga ketiadaan/kehadiran baris matriks
 * benar-benar menentukan lolos/tolak. Prisma & SupabaseSsoGuard di-fake in-memory
 * (ZERO DB / ZERO JWKS network / ZERO secret / ZERO PHI).
 */

import "reflect-metadata";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ExecutionContext, ForbiddenException, HttpException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { of } from "rxjs";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { INTERNAL_STAFF_COOKIE } from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import { SSO_COOKIE_NAME } from "../../src/modules/auth/sso-session-cookie.util";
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
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

const H_A = "rs-a";
const H_B = "rs-b";
const VISIT_OPTIONS_KEY = "GET /billing/visit-options";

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

function internalActor(over: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: "staff-sub",
    principalKind: "INTERNAL_STAFF",
    localUserId: "staff-local",
    email: "staff@example.local",
    roles: ["CASHIER"],
    permissions: ["patients.read", "billing.read", "billing.write", "billing.approve", "reports.read"],
    hospitalId: H_A,
    ...over
  };
}

function makeContext(headers: Record<string, string | undefined>): {
  context: ExecutionContext;
  req: Record<string, any>;
} {
  const req: Record<string, any> = { headers, method: "GET", user: undefined, internalSession: undefined };
  const res = {
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    append(k: string, v: string) { this.headers[k] = v; }
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res, getNext: () => undefined }),
    getClass: () => BillingController,
    getHandler: () => BillingController.prototype.visitOptions,
    getType: () => "http",
    getArgs: () => [req, res],
    getArgByIndex: (i: number) => [req, res][i]
  } as unknown as ExecutionContext;
  return { context, req };
}

/** InternalSessionGuard.memakai findByToken/assertUsable/loadPrincipal/touch; cookie valid = token uji. */
function makeInternalGuard(principal: JwtPayload): InternalSessionGuard {
  const session = {
    id: "sess-test",
    userId: principal.localUserId,
    expiresAt: new Date(Date.now() + 3_600_000),
    absoluteExpiresAt: null,
    lastUsedAt: null,
    revokedAt: null
  };
  const sessions = {
    findByToken: async (token: string) => (token === "valid-staff-token" ? session : null),
    assertUsable: () => undefined,
    loadPrincipal: async (_s: unknown, audience: string) => {
      if (audience !== "staff") throw new Error(`unexpected audience: ${audience}`);
      return principal;
    },
    touch: async (s: unknown) => s
  };
  return new InternalSessionGuard(sessions as never, reflector);
}

/** Test double SupabaseSsoGuard (tanpa JWKS/network): hanya memasang prinsipal admin kanonis. */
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

function makeAccessService(rolesByUser: Record<string, string[]>): ClinicalAccessService {
  const prisma = {
    user: {
      findUnique: async ({ where }: any) => {
        const id = String(where.id ?? where.supabaseSub);
        return { roles: (rolesByUser[id] ?? []).map((key) => ({ role: { key } })) };
      }
    }
  };
  return new ClinicalAccessService(prisma as unknown as PrismaService);
}

function makeBillingFixture() {
  const visits = [
    {
      id: "v-a", hospitalId: H_A, endedAt: null, invoice: null,
      startedAt: new Date("2026-12-28T01:00:00Z"),
      patient: { id: "p-a", mrn: "MRN000001", name: "Pasien A" },
      doctor: { id: "d-a", name: "Dokter A" },
      department: { id: "dept-a", name: "UMUM" }
    },
    {
      id: "v-b", hospitalId: H_B, endedAt: null, invoice: null,
      startedAt: new Date("2026-12-28T02:00:00Z"),
      patient: { id: "p-b", mrn: "MRN000002", name: "Pasien B" },
      doctor: { id: "d-b", name: "Dokter B" },
      department: { id: "dept-b", name: "UMUM" }
    }
  ];
  const matches = (v: any, where: any) =>
    (!where.hospitalId || v.hospitalId === where.hospitalId) &&
    (where.endedAt !== null || v.endedAt === null) &&
    (where.invoice?.is !== null || v.invoice === null);
  const prisma = {
    visit: {
      count: async ({ where }: any) => visits.filter((v) => matches(v, where)).length,
      findMany: async ({ where, skip, take }: any) =>
        visits.filter((v) => matches(v, where)).slice(skip, skip + take).map((v) => ({
          id: v.id, startedAt: v.startedAt, patient: v.patient, doctor: v.doctor, department: v.department
        }))
    }
  };
  return new BillingController(new BillingService(prisma as any, { create: async () => undefined } as any));
}

async function runGuardPipeline(
  headers: Record<string, string | undefined>,
  actor: JwtPayload,
  rolesByUser: Record<string, string[]>
) {
  const { context, req } = makeContext(headers);
  const door = new DoorResolutionGuard(makeSsoDouble() as never, makeInternalGuard(actor));
  const permissions = new PermissionsGuard(reflector);
  const access = makeAccessService(rolesByUser);
  const interceptor = new ClinicalAccessInterceptor(reflector, access);
  const controller = makeBillingFixture();

  await door.canActivate(context);                       // 401 tanpa pintu / SSO invalid
  await permissions.canActivate(context);                // 403 tanpa permission
  const observable = await interceptor.intercept(context, {
    handle: () => of(controller.visitOptions(req.user, { page: 1, limit: 20 }))
  });
  return observable;
}

function statusOf(error: unknown): number {
  if (error instanceof HttpException) return error.getStatus();
  return 500;
}

describe("DEV-0060 — matriks Fase 7: GET /billing/visit-options", () => {
  it("baris matriks identik dengan entri billing GET existing (F6 / [...BILLING, ...READ])", () => {
    expect(routeKey(reflector, BillingController, BillingController.prototype.visitOptions)).toBe(VISIT_OPTIONS_KEY);
    const added = findMatrixRow(VISIT_OPTIONS_KEY);
    const existing = findMatrixRow("GET /billing");
    expect(added).toBeDefined();
    expect(existing).toBeDefined();
    expect({ phase: added?.phase, roles: added?.roles, note: added?.note })
      .toEqual({ phase: existing?.phase, roles: existing?.roles, note: existing?.note });
    expect(added?.roles).toContain("CASHIER");
    expect(added?.phase).toBe("F6");
  });

  it("principal internal CASHIER dengan billing.read → lolos guard+matriks, 200, lintang RS tersaring", async () => {
    const actor = internalActor();
    const observable = await runGuardPipeline(
      { cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` },
      actor,
      { [actor.localUserId!]: ["CASHIER"] }
    );
    const res: any = await new Promise((resolve, reject) => {
      observable.subscribe({ next: resolve, error: reject });
    });
    expect(res.success).toBe(true);
    expect(res.data.map((v: any) => v.id)).toEqual(["v-a"]);
    expect(res.meta.total).toBe(1);
    expect(JSON.stringify(res.data)).not.toContain("complaint");
  });

  it("principal internal TANPA billing.read → 403 (PermissionsGuard)", async () => {
    const actor = internalActor({ roles: ["DOCTOR"], permissions: ["patients.read"] });
    try {
      await runGuardPipeline({ cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` }, actor, {
        [actor.localUserId!]: ["DOCTOR"]
      });
      throw new Error("expected 403");
    } catch (error) {
      expect(statusOf(error)).toBe(403);
      expect((error as HttpException).message).toContain("Insufficient permissions");
    }
  });

  it("billing.read tanpa peran matriks / PATIENT → 403 (ClinicalAccessService)", async () => {
    for (const roleKey of ["UNKNOWN_ROLE", "PATIENT"]) {
      const actor = internalActor({ roles: [roleKey] });
      try {
        await runGuardPipeline({ cookie: `${INTERNAL_STAFF_COOKIE}=valid-staff-token` }, actor, {
          [actor.localUserId!]: [roleKey]
        });
        throw new Error(`expected 403 for ${roleKey}`);
      } catch (error) {
        expect(statusOf(error)).toBe(403);
      }
    }
  });

  it("tanpa sesi / penanda pintu → 401 (DoorResolutionGuard)", async () => {
    try {
      await runGuardPipeline({}, internalActor(), { "staff-local": ["CASHIER"] });
      throw new Error("expected 401");
    } catch (error) {
      expect(statusOf(error)).toBe(401);
      expect((error as HttpException).message).toContain("Silakan masuk");
    }
  });

  it("ADMIN_SSO short-circuit tetap jalan (lintas RS tanpa filter tenant)", async () => {
    const observable = await runGuardPipeline(
      { authorization: "Bearer sso-admin-test", cookie: `${SSO_COOKIE_NAME}=ignored` },
      ADMIN_SSO,
      { [ADMIN_SSO.localUserId!]: [] }
    );
    const res: any = await new Promise((resolve, reject) => {
      observable.subscribe({ next: resolve, error: reject });
    });
    expect(res.success).toBe(true);
    expect(res.data.map((v: any) => v.id)).toEqual(["v-a", "v-b"]);
    expect(res.meta.total).toBe(2);
  });

  it("default-deny Fase 7 tidak dilonggarkan untuk route klinis lain", async () => {
    const access = makeAccessService({ "staff-local": ["CASHIER"] });
    try {
      await access.authorize(internalActor(), "GET /billing/route-yang-belum-terdaftar");
      throw new Error("expected 403");
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).message).toContain("default-deny Fase 7");
    }
  });

  it("audit seluruh controller klinis: setiap route ber-prefix klinis punya baris matriks", () => {
    const srcRoot = join(import.meta.dir, "../../src/modules");
    const matrixKeys = new Set(CLINICAL_ROLE_MATRIX.map((r) => r.key));
    const missing: string[] = [];
    for (const mod of readdirSync(srcRoot)) {
      const dir = join(srcRoot, mod);
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".controller.ts")) continue;
        const lines = readFileSync(join(dir, file), "utf8").split("\n");
        const cp = lines.join("\n").match(/@Controller\(["']([^"']*)["']\)/)?.[1] ?? "";
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(/@(Get|Post|Put|Patch|Delete)\((?:["']([^"']*)["'])?\)/);
          if (!m) continue;
          const full = [cp, m[2] ?? ""].filter(Boolean).join("/").replace(/\/{2,}/g, "/").replace(/\/$/, "");
          const key = `${m[1].toUpperCase()} /${full.replace(/^\/+/, "")}`;
          const prefix = full.split("/").filter(Boolean)[0] ?? "";
          if (CLINICAL_CONTROLLERS.has(prefix) && !matrixKeys.has(key)) missing.push(key);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("tidak ada visits.read untuk CASHIER di rbac-seed", () => {
    const seed = readFileSync(join(import.meta.dir, "../../../../packages/db/prisma/rbac-seed.ts"), "utf8");
    const block = seed.match(/key: "CASHIER"[\s\S]*?permissions:\s*\[([^\]]*)\]/)?.[1] ?? "";
    expect(block).not.toContain("visits.read");
    expect(block).toContain("billing.read");
  });
});

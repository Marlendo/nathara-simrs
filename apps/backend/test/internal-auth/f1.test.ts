/**
 * F1 acceptance tests — kontrak SA-SIMRS-0020 §10 (AT-01..AT-26).
 * Runner: bun test apps/backend/test/internal-auth
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & ConfigService DI-FAKE (in-memory) agar deterministik dan aman.
 * Skenario yang WAJIB memakai runtime human (cookie jar browser + IdP prod +
 * DB staging) dicatat di plan/dev_simrs_0024_f1_internal_auth.md.
 */

import "reflect-metadata";

import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import { normalizeRoleKey } from "../../src/modules/auth/auth-role.util";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CsrfGuard } from "../../src/modules/auth/csrf.guard";
import { DoorResolutionGuard } from "../../src/modules/auth/door-resolution.guard";
import { performInternalLogout } from "../../src/modules/auth/internal-logout.util";
import {
  clearInternalCsrfCookieHeader,
  clearInternalStaffCookieHeader,
  hashOpaqueToken,
  internalCsrfCookieHeader,
  internalStaffCookieHeader,
  readCookieHeader
} from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionGuard } from "../../src/modules/auth/internal-session.guard";
import { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import { createSsoSessionCookie, clearSsoSessionCookieHeader, SSO_COOKIE_NAME } from "../../src/modules/auth/sso-session-cookie.util";
import { SupabaseSsoGuard } from "../../src/modules/auth/supabase-sso.guard";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type FakeUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  departmentId: string | null;
  supabaseSub: string | null;
  passwordHash: string | null;
  lockedUntil: Date | null;
};

type FakeSession = {
  id: string;
  userId: string;
  refreshToken: string;
  expiresAt: Date;
  absoluteExpiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

type FakeAssignment = {
  userId: string;
  role: { key: string; permissions: Array<{ permission: { key: string } }> };
};

function makeFake() {
  const users: FakeUser[] = [];
  const sessions: FakeSession[] = [];
  const assignments: FakeAssignment[] = [];
  const writes: string[] = [];
  const patients: Array<{ userId: string; hospitalId: string }> = [];
  const audits: Array<Record<string, unknown>> = [];

  const selectFields = <T extends object>(row: T | null, _select?: unknown): T | null => row;

  const prisma = {
    user: {
      findUnique: async ({ where, select }: { where: Record<string, unknown>; select?: Record<string, unknown> }) => {
        const key = Object.keys(where)[0] as keyof FakeUser;
        const row = selectFields(users.find((u) => u[key] === where[key]) ?? null);
        if (!row) return null;
        const out = { ...row } as Record<string, unknown>;
        // I7/§1.1: dukung nested select sessions/roles yang dipakai assertSsoLinkable.
        if (select?.sessions) out.sessions = sessions.filter((s) => s.userId === row.id);
        if (select?.roles) out.roles = assignments.filter((a) => a.userId === row.id).map((a) => ({ role: a.role }));
        return out;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeUser> }) => {
        writes.push(`user.update:${where.id}`);
        const row = users.find((u) => u.id === where.id);
        if (!row) throw new Error("P2025");
        Object.assign(row, data);
        return row;
      },
      create: async ({ data }: { data: Partial<FakeUser> }) => {
        writes.push("user.create");
        const row: FakeUser = {
          id: `usr_${users.length + 1}`,
          email: data.email ?? "",
          name: data.name ?? "",
          status: data.status ?? "ACTIVE",
          hospitalId: data.hospitalId ?? null,
          departmentId: data.departmentId ?? null,
          supabaseSub: data.supabaseSub ?? null,
          passwordHash: data.passwordHash ?? null,
          lockedUntil: data.lockedUntil ?? null
        };
        users.push(row);
        return row;
      }
    },
    userRole: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        assignments.filter((a) => a.userId === where.userId).map((a) => ({ role: a.role }))
    },
    patient: {
      findUnique: async ({ where }: { where: { userId: string } }) => {
        const p = patients.find((x) => x.userId === where.userId);
        return p ? { hospitalId: p.hospitalId } : null;
      }
    },
    userSession: {
      create: async ({ data }: { data: Partial<FakeSession> }) => {
        writes.push("session.create");
        const row: FakeSession = {
          id: `sess_${sessions.length + 1}`,
          userId: data.userId ?? "",
          refreshToken: data.refreshToken ?? "",
          expiresAt: data.expiresAt ?? new Date(),
          absoluteExpiresAt: data.absoluteExpiresAt ?? null,
          lastUsedAt: data.lastUsedAt ?? null,
          revokedAt: null
        };
        sessions.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { refreshToken?: string; id?: string } }) => {
        if (where.refreshToken !== undefined) return sessions.find((s) => s.refreshToken === where.refreshToken) ?? null;
        return sessions.find((s) => s.id === where.id) ?? null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeSession> }) => {
        writes.push("session.update");
        const row = sessions.find((s) => s.id === where.id);
        if (!row) throw new Error("P2025");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<FakeSession> }) => {
        writes.push("session.updateMany");
        let count = 0;
        for (const s of sessions) {
          if (where.id !== undefined && s.id !== where.id) continue;
          if (where.userId !== undefined && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      }
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push("audit.create");
        audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
  };
  return { users, sessions, assignments, patients, writes, audits, prisma };
}

function config(values: Record<string, unknown> = {}): ConfigService {
  return { get: (k: string, d?: unknown) => (k in values ? values[k] : d) } as unknown as ConfigService;
}

function services(fake = makeFake(), conf = config()) {
  const sessions = new InternalSessionService(fake.prisma as unknown as PrismaService, conf);
  const auditLogs = { create: async (input: Record<string, unknown>) => { fake.writes.push("audit.create"); return input; } };
  return { fake, sessions, auditLogs: auditLogs as never };
}

function ctx(headers: Record<string, string | undefined>, extra: { method?: string; audience?: string; perms?: string[] } = {}) {
  const req: Record<string, unknown> = { headers, method: extra.method ?? "GET", user: undefined, internalSession: undefined };
  const res = {
    headers: {} as Record<string, string>,
    appends: [] as string[],
    setHeader(k: string, v: string) { this.headers[k] = v; },
    append(k: string, v: string) { this.appends.push(v); }
  };
  const reflector = {
    getAllAndOverride: () => (extra.perms !== undefined ? extra.perms : (extra.audience ?? "staff"))
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => ({}),
    getClass: () => ({})
  };
  return { context: context as never, req, res, reflector };
}

function role(key: string, ...permissions: string[]): FakeAssignment {
  return { userId: "", role: { key, permissions: permissions.map((p) => ({ permission: { key: p } })) } };
}

function addStaff(fake: ReturnType<typeof makeFake>, over: Partial<FakeUser> = {}): FakeUser {
  const user: FakeUser = {
    id: over.id ?? `u${fake.users.length + 1}`,
    email: over.email ?? `staff${fake.users.length + 1}@nathara.ac.id`,
    name: "Staf Uji",
    status: over.status ?? "ACTIVE",
    hospitalId: over.hospitalId === undefined ? "hospital-A" : over.hospitalId,
    departmentId: null,
    supabaseSub: over.supabaseSub ?? null,
    passwordHash: over.passwordHash ?? null,
    lockedUntil: over.lockedUntil ?? null
  };
  fake.users.push(user);
  return user;
}

async function sessionFor(s: InternalSessionService, user: FakeUser, now = new Date()) {
  return s.create({ userId: user.id, now });
}

/** HttpException punya `.response` object — cek `code` stabil, bukan pesan bebas. */
function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect((error as { response?: { code?: string } }).response?.code).toBe(code);
    return;
  }
  throw new Error(`expected throw with code=${code}`);
}

const STAFF_COOKIE = (token: string) => `simrs_staff=${encodeURIComponent(token)}`;

// ───────────────────────────── AT-01 / AT-02 / AT-14 / AT-15 ─────────────────────────────

describe("AT-01/02/14/15 — isolasi pintu tanpa fallback", () => {
  it("AT-01: cookie simrs_sso valid DITOLAK pintu internal (401 unauthenticated)", async () => {
    const { sessions } = services();
    const guard = new InternalSessionGuard(sessions, ctx({}).reflector as never);
    const c = ctx({ cookie: `${SSO_COOKIE_NAME}=v1.anything.sig` });
    await expect(guard.canActivate(c.context)).rejects.toMatchObject({ status: 401, response: { code: "unauthenticated" } });
  });

  it("AT-02: cookie simrs_staff DITOLAK pintu SSO (401)", async () => {
    const guard = new SupabaseSsoGuard(config(), {} as never);
    const c = ctx({ cookie: STAFF_COOKIE("opaque-token") });
    await expect(guard.canActivate(c.context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("AT-14: tanpa cookie → 401 unauthenticated", async () => {
    const { sessions } = services();
    const guard = new InternalSessionGuard(sessions, ctx({}).reflector as never);
    await expect(guard.canActivate(ctx({}).context)).rejects.toMatchObject({ response: { code: "unauthenticated" } });
  });

  it("AT-15: Bearer SSO diabaikan guard internal (401)", async () => {
    const { sessions } = services();
    const guard = new InternalSessionGuard(sessions, ctx({}).reflector as never);
    const c = ctx({ authorization: "Bearer some.jwt.token" });
    await expect(guard.canActivate(c.context)).rejects.toMatchObject({ response: { code: "unauthenticated" } });
  });
});

// ───────────────────────────── AT-03 / AT-04 / AT-05 ─────────────────────────────

describe("AT-03/04/05 — principal & reserved role", () => {
  it("AT-03: akun dengan supabaseSub ditolak pintu internal (403 sso-account)", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { supabaseSub: "sso-sub-1" });
    svc.fake.assignments.push(role("DOCTOR"));
    svc.fake.assignments[0]!.userId = user.id;
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
      status: 403, response: { code: "sso-account" }
    });
  });

  it("AT-04: Role.key SYSTEM_ADMIN dan alias 'admin' → 403 role-reserved", async () => {
    for (const key of ["SYSTEM_ADMIN", "admin", "AdMiN"]) {
      const svc = services();
      const user = addStaff(svc.fake);
      const a = role(key);
      a.userId = user.id;
      svc.fake.assignments.push(a);
      const { token } = await sessionFor(svc.sessions, user);
      const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
      await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
        status: 403, response: { code: "role-reserved" }
      });
    }
  });

  it("AT-05: guard SSO menandai ADMIN_SSO; PermissionsGuard short-circuit HANYA di sini", async () => {
    const conf = config({
      SUPABASE_JWKS_URL: "https://api.nathara.ac.id/.well-known/jwks.json",
      SUPABASE_ISSUER: "https://api.nathara.ac.id"
    });
    const fake = makeFake();
    addStaff(fake, { id: "local-admin", supabaseSub: "sub-admin" });
    const guard = new SupabaseSsoGuard(conf, fake.prisma as never);
    // stub verifikasi tanpa JWKS nyata (claim sudah exact admin+SIMRS)
    (guard as unknown as { verifyAccessToken: unknown }).verifyAccessToken = async () => ({
      sub: "sub-admin", email: "admin@nathara.ac.id", name: "Admin", hasRealName: true,
      role: "admin", scope: "SIMRS", principalKind: "ADMIN_SSO"
    });
    const c = ctx({ authorization: "Bearer test-token" });
    expect(await guard.canActivate(c.context)).toBe(true);
    expect((c.req.user as Record<string, unknown>).principalKind).toBe("ADMIN_SSO");

    const pg = new PermissionsGuard({ getAllAndOverride: () => ["users.read"] } as never);
    expect(pg.canActivate({ ...c.context, getHandler: () => ({}), getClass: () => ({}) } as never)).toBe(true);
    // Principal internal (tanpa principalKind) tidak short-circuit walau permissions ["*"].
    const internal = ctx({ authorization: "Bearer x" }, { perms: ["users.read"] });
    internal.req.user = { role: "admin", scope: "SIMRS", permissions: ["*"] };
    expect(() =>
      new PermissionsGuard({ getAllAndOverride: () => ["users.read"] } as never).canActivate(internal.context)
    ).toThrow();
  });
});

// ───────────────────────────── AT-06 / AT-21 ─────────────────────────────

describe("AT-06/21 — RBAC loader & tenant", () => {
  it("AT-06: permission patients.read → lolos; tanpa permission → 403 insufficient-permissions", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const a = role("NURSE", "patients.read");
    a.userId = user.id;
    svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    // loader
    const session = (await svc.sessions.findByToken(token))!;
    const principal = await svc.sessions.loadPrincipal(session, "staff");
    expect(principal.permissions).toContain("patients.read");

    const pg = new PermissionsGuard({ getAllAndOverride: () => ["patients.read"] } as never);
    const granted = ctx({});
    granted.req.user = principal;
    expect(pg.canActivate(granted.context)).toBe(true);
    const denied = ctx({});
    denied.req.user = { ...principal, permissions: [] };
    expect(() => pg.canActivate(denied.context)).toThrow(ForbiddenException);
  });

  it("AT-21: HOSPITAL_ADMIN hospitalId=A — principal memakai hospitalId DB", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { hospitalId: "hospital-A" });
    const a = role("HOSPITAL_ADMIN", "patients.read");
    a.userId = user.id;
    svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    const c = ctx({ cookie: STAFF_COOKIE(token), body: { hospitalId: "hospital-B" }, query: { hospitalId: "hospital-B" } });
    expect(await guard.canActivate(c.context)).toBe(true);
    expect((c.req.user as Record<string, unknown>).hospitalId).toBe("hospital-A");
    expect(normalizeRoleKey("HOSPITAL_ADMIN")).toBe("HOSPITAL_ADMIN");
  });
});

// ───────────────────────────── AT-07 / AT-08 / AT-25 ─────────────────────────────

describe("AT-07/08/25 — status, tenant, sumber field", () => {
  it("AT-07a: status INACTIVE → 403 account-disabled", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { status: "INACTIVE" });
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
      response: { code: "account-disabled" }
    });
  });

  it("AT-07b: lockedUntil masa depan → 403 account-locked + Retry-After", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { lockedUntil: new Date(Date.now() + 120_000) });
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    const c = ctx({ cookie: STAFF_COOKIE(token) });
    await expect(guard.canActivate(c.context)).rejects.toMatchObject({ response: { code: "account-locked" } });
    expect(c.res.headers["Retry-After"]).toBeTruthy();
  });

  it("AT-08: hospitalId/departmentId SELALU dari DB (body/query diabaikan)", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { hospitalId: "hospital-A" });
    const a = role("RECEPTIONIST"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    const c = ctx({ cookie: STAFF_COOKIE(token), body: { hospitalId: "hospital-Z" }, query: { departmentId: "dep-Z" }, headers2: {} });
    c.req.headers["x-hospital-id"] = "hospital-Z";
    expect(await guard.canActivate(c.context)).toBe(true);
    expect((c.req.user as Record<string, unknown>).hospitalId).toBe("hospital-A");
    expect((c.req.user as Record<string, unknown>).departmentId).toBeNull();
  });

  it("AT-25: INTERNAL_STAFF hospitalId=null → 403 tenant-missing", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { hospitalId: null });
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
      response: { code: "tenant-missing" }
    });
  });
});

// ───────────────────────────── AT-09 / AT-13 ─────────────────────────────

describe("AT-09/13 — sliding & throttle", () => {
  it("AT-09: idle lewat / absolut lewat → session-expired; sliding dibatasi absolut", async () => {
    const svc = services();
    const now = new Date("2026-12-17T00:00:00.000Z");
    const s = await svc.sessions.create({ userId: "u", now });
    const idleExpired = { ...s.session, expiresAt: new Date(now.getTime() - 1000) };
    expectCode(() => svc.sessions.assertUsable(idleExpired, now), "session-expired");
    const absExpired = { ...s.session, absoluteExpiresAt: new Date(now.getTime() - 1000) };
    expectCode(() => svc.sessions.assertUsable(absExpired, now), "session-expired");
    const noAbsolute = { ...s.session, absoluteExpiresAt: null };
    expectCode(() => svc.sessions.assertUsable(noAbsolute, now), "session-expired");
    const touched = await svc.sessions.touch({ ...s.session, lastUsedAt: new Date(now.getTime() - 120_000) }, now);
    expect(touched.expiresAt.getTime()).toBeLessThanOrEqual(s.session.absoluteExpiresAt!.getTime());
  });

  it("AT-13: dua request <60 dtk → lastUsedAt TIDAK ditulis dua kali; cookie tetap di-reissue", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const now = new Date();
    const { token } = await svc.sessions.create({ userId: user.id, now });
    const writesBefore = svc.fake.writes.filter((w) => w === "session.update").length;
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);
    const c = ctx({ cookie: STAFF_COOKIE(token) });
    expect(await guard.canActivate(c.context)).toBe(true);
    expect(svc.fake.writes.filter((w) => w === "session.update").length).toBe(writesBefore);
    expect(c.res.appends.some((h) => h.startsWith("simrs_staff="))).toBe(true);
  });
});

// ───────────────────────────── AT-10 / AT-11 / AT-19 ─────────────────────────────

describe("AT-10/11/19 — cookie flags & logout", () => {
  it("AT-19: simrs_staff HttpOnly+Strict+Secure; simrs_csrf Strict TANPA HttpOnly", () => {
    expect(internalStaffCookieHeader("t", 1800)).toContain("HttpOnly");
    expect(internalStaffCookieHeader("t", 1800)).toContain("SameSite=Strict");
    expect(internalStaffCookieHeader("t", 1800)).toContain("Secure");
    const csrf = internalCsrfCookieHeader("c", 1800);
    expect(csrf).toContain("SameSite=Strict");
    expect(csrf).not.toContain("HttpOnly");
  });

  it("AT-10: logout internal hapus simrs_staff + simrs_csrf, TIDAK simrs_sso", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token, session } = await sessionFor(svc.sessions, user);
    const res = {
      appends: [] as string[],
      append(k: string, v: string) { this.appends.push(v); }
    };
    await performInternalLogout({
      sessions: svc.sessions,
      auditLogs: svc.auditLogs,
      cookieHeader: `${STAFF_COOKIE(token)}; simrs_sso=v1.x.y`,
      res
    });
    expect(res.appends.some((h) => h.startsWith("simrs_staff=;"))).toBe(true);
    expect(res.appends.some((h) => h.startsWith("simrs_csrf=;"))).toBe(true);
    expect(res.appends.some((h) => h.startsWith("simrs_sso="))).toBe(false);
    expect(svc.fake.sessions.find((s) => s.id === session.id)?.revokedAt).toBeTruthy();
  });

  it("AT-11: logout SSO hanya hapus simrs_sso", () => {
    const header = clearSsoSessionCookieHeader();
    expect(header).toContain("simrs_sso=;");
    expect(header).not.toContain("simrs_staff");
    expect(header).not.toContain("simrs_csrf");
  });
});

// ───────────────────────────── AT-12 ─────────────────────────────

describe("AT-12 — CSRF double-submit + Origin", () => {
  const cs = config({ APP_URL: "https://simrs.nathara.ac.id", CORS_ORIGIN: "https://simrs.nathara.ac.id" });
  const csrf = new CsrfGuard(cs);
  const token = "csrf-token-value";

  it("mutasi tanpa X-CSRF-Token → 400 csrf-invalid", () => {
    const c = ctx({ cookie: `simrs_csrf=${token}`, origin: "https://simrs.nathara.ac.id" }, { method: "POST" });
    expectCode(() => csrf.canActivate(c.context), "csrf-invalid");
  });
  it("token salah → 400 csrf-invalid", () => {
    const c = ctx({ cookie: `simrs_csrf=${token}`, "x-csrf-token": "lain", origin: "https://simrs.nathara.ac.id" }, { method: "POST" });
    expectCode(() => csrf.canActivate(c.context), "csrf-invalid");
  });
  it("Origin asing → 403 csrf-origin", () => {
    const c = ctx({ cookie: `simrs_csrf=${token}`, "x-csrf-token": token, origin: "https://jahat.example" }, { method: "POST" });
    expectCode(() => csrf.canActivate(c.context), "csrf-origin");
  });
  it("tanpa Origin & Sec-Fetch-Site → 403 csrf-origin; same-origin lolos; GET exempt", () => {
    const none = ctx({ cookie: `simrs_csrf=${token}`, "x-csrf-token": token }, { method: "POST" });
    expectCode(() => csrf.canActivate(none.context), "csrf-origin");
    const same = ctx({ cookie: `simrs_csrf=${token}`, "x-csrf-token": token, "sec-fetch-site": "same-origin" }, { method: "POST" });
    expect(csrf.canActivate(same.context)).toBe(true);
    expect(csrf.canActivate(ctx({}, { method: "GET" }).context)).toBe(true);
  });
});

// ───────────────────────────── AT-16 / AT-18 / AT-22 (statik) ─────────────────────────────

const SRC = join(import.meta.dir, "../../src");

describe("AT-16/18/22 —_scan statis_", () => {
  it("AT-16: tidak ada handler memakai SupabaseSsoGuard + InternalSessionGuard sekaligus", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (entry.name.endsWith(".ts")) files.push(p);
      }
    };
    walk(SRC);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const line of text.split("\n")) {
        if (!line.includes("@UseGuards")) continue;
        const hasSso = line.includes("SupabaseSsoGuard");
        const hasInternal = line.includes("InternalSessionGuard");
        expect(hasSso && hasInternal).toBe(false);
      }
    }
  });

  it("AT-18: MFA DEFERRED — tidak ada route mfa, kolom schema tetap, principal tanpa field MFA", () => {
    const controllers = join(SRC, "modules");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".controller.ts")) files.push(p);
      }
    };
    walk(controllers);
    for (const f of files) {
      expect(readFileSync(f, "utf8")).not.toMatch(/@(Get|Post|Put|Patch|Delete)\(["'][^"']*mfa/i);
    }
    const schema = readFileSync(join(SRC, "../../../packages/db/prisma/schema.prisma"), "utf8");
    expect(schema).toContain("mfaEnabled");
    expect(schema).toContain("mfaSecret");
    const principal = readFileSync(join(SRC, "common/auth/principal.ts"), "utf8");
    // TIDAK ada FIELD MFA pada principal (komentar "MFA DEFERRED" boleh ada).
    expect(principal).not.toMatch(/\b(mfaEnabled|mfaSecret|mfaVerified|mfaVerifiedAt)\b/i);
  });

  it("AT-22: portal pasien/self-signup tetap non-aktif di F1", () => {
    const principal = readFileSync(join(SRC, "common/auth/principal.ts"), "utf8");
    expect(principal).toContain("INTERNAL_PATIENT");
    const door = readFileSync(join(SRC, "modules/auth/door-resolution.guard.ts"), "utf8");
    expect(door).toContain("TIDAK dipasang");
  });
});

// ───────────────────────────── AT-17 / AT-20 / AT-23 / AT-24 / AT-26 ─────────────────────────────

describe("AT-17 — audit actorId lokal", () => {
  it("logout menulis AuditLog.actorId = User.id (bukan sub), metadata tanpa token", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { id: "local-user-42", supabaseSub: null });
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const res = { appends: [] as string[], append(k: string, v: string) { this.appends.push(v); } };
    // [F2/L1] audit ditulis di dalam $transaction service, bukan lewat argumen auditLogs.
    await performInternalLogout({
      sessions: svc.sessions,
      cookieHeader: STAFF_COOKIE(token),
      res
    });
    const captured = svc.fake.audits.find((row) => row.action === "LOGOUT");
    expect(captured).not.toBeNull();
    expect(captured!.actorId).toBe("local-user-42");
    expect(JSON.stringify(captured)).not.toContain(token);
  });
});

describe("AT-20 — rotasi token & reuse", () => {
  it("token lama setelah rotasi → session-revoked; revokeAllForUser bekerja", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const created = await svc.sessions.create({ userId: user.id });
    const rotated = await svc.sessions.rotate(created.session);
    const oldSession = await svc.sessions.findByToken(created.token);
    expect(oldSession?.revokedAt).toBeTruthy();
    expectCode(() => svc.sessions.assertUsable(oldSession!), "session-revoked");
    expect((await svc.sessions.findByToken(rotated.token))?.revokedAt).toBeNull();
    const count = await svc.sessions.revokeAllForUser(user.id);
    expect(count).toBeGreaterThanOrEqual(1);
  });
});

describe("AT-23 — I7: SSO tidak boleh meng-claim akun internal by-email", () => {
  const ssoFixture = (email: string) => ({
    sub: "sub-X", email, name: "Admin SSO", hasRealName: true,
    role: "admin", scope: "SIMRS", principalKind: "ADMIN_SSO" as const
  });

  it("passwordHash non-null + email sama → 403 sso-account-conflict, TANPA update", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { email: "x@y.test", supabaseSub: null, passwordHash: "hash" });
    const before = { ...user };
    const auth = new AuthService(svc.fake.prisma as never, svc.auditLogs);
    await expect(auth.ssoLogin(ssoFixture("x@y.test"))).rejects.toMatchObject({
      response: { code: "sso-account-conflict" }
    });
    expect(svc.fake.users[0]!.supabaseSub).toBe(before.supabaseSub);
    expect(svc.fake.writes.some((w) => w.startsWith("user.update"))).toBe(false);
  });

  it("UserRole internal (HOSPITAL_ADMIN) + email sama → 403 sso-account-conflict", async () => {
    const svc = services();
    const user = addStaff(svc.fake, { email: "staff@y.test", supabaseSub: null });
    const a = role("HOSPITAL_ADMIN", "patients.read"); a.userId = user.id; svc.fake.assignments.push(a);
    const auth = new AuthService(svc.fake.prisma as never, svc.auditLogs);
    await expect(auth.ssoLogin(ssoFixture("staff@y.test"))).rejects.toMatchObject({
      response: { code: "sso-account-conflict" }
    });
    expect(svc.fake.users[0]!.supabaseSub).toBeNull();
  });

  it("regresi: akun tanpa penanda internal + email sama BOLEH di-link (200)", async () => {
    const svc = services();
    addStaff(svc.fake, { email: "link@y.test", supabaseSub: null });
    const a = role("SYSTEM_ADMIN"); a.userId = svc.fake.users[0]!.id; svc.fake.assignments.push(a);
    const auth = new AuthService(svc.fake.prisma as never, svc.auditLogs);
    const result = await auth.ssoLogin(ssoFixture("link@y.test"));
    expect(result.user.supabaseSub).toBe("sub-X");
    expect(svc.fake.users[0]!.supabaseSub).toBe("sub-X");
  });
});

describe("AT-24 — I9: principal dihitung per request (tanpa cache)", () => {
  it("role diubah → 403; status INACTIVE → 403; revoke → 401; tanpa re-login", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const a = role("DOCTOR", "patients.read"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token, session } = await sessionFor(svc.sessions, user);
    const guard = new InternalSessionGuard(svc.sessions, ctx({}).reflector as never);

    // #1 — lolos
    expect(await guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }, { perms: ["patients.read"] }).context)).toBe(true);

    // #2 — ubah UserRole di DB, cookie sama
    svc.fake.assignments.length = 0;
    await expect(
      guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }, { perms: ["patients.read"] }).context)
    ).rejects.toMatchObject({ response: { code: "insufficient-permissions" } });

    // #3 — status INACTIVE
    user.status = "INACTIVE";
    await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
      response: { code: "account-disabled" }
    });

    // #4 — revoke sesi
    user.status = "ACTIVE";
    await svc.sessions.revoke(session.id);
    await expect(guard.canActivate(ctx({ cookie: STAFF_COOKIE(token) }).context)).rejects.toMatchObject({
      response: { code: "session-revoked" }
    });
  });
});

describe("AT-26 — R3/R4: dua cookie pada route shared", () => {
  it("(a) simrs_sso invalid + simrs_staff valid → 401, TANPA fallback", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const a = role("DOCTOR"); a.userId = user.id; svc.fake.assignments.push(a);
    const { token } = await sessionFor(svc.sessions, user);
    const sso = { canActivate: async () => { throw new UnauthorizedException("SSO invalid"); } };
    const internal = { canActivate: async () => true };
    const guard = new DoorResolutionGuard(sso as never, internal as never);
    const c = ctx({ cookie: `${SSO_COOKIE_NAME}=invalid; ${STAFF_COOKIE(token)}` });
    await expect(guard.canActivate(c.context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("(b) simrs_sso valid + simrs_staff valid → deterministic ADMIN_SSO", async () => {
    const svc = services();
    const user = addStaff(svc.fake);
    const { token } = await sessionFor(svc.sessions, user);
    let called = "none";
    const sso = { canActivate: async () => { called = "sso"; return true; } };
    const internal = { canActivate: async () => { called = "internal"; return true; } };
    const guard = new DoorResolutionGuard(sso as never, internal as never);
    const c = ctx({ cookie: `${SSO_COOKIE_NAME}=v1.valid.sig; ${STAFF_COOKIE(token)}` });
    expect(await guard.canActivate(c.context)).toBe(true);
    expect(called).toBe("sso");
  });

  it("(c) SSO cookie punya secret uji acak — verifikasi util tidak memakai secret repo", () => {
    const secret = randomBytes(32).toString("hex");
    const cookie = createSsoSessionCookie(
      { sub: "sub-test", uid: "local-test", role: "admin", scope: "SIMRS" }, secret
    );
    expect(cookie.startsWith("v1.")).toBe(true);
    expect(hashOpaqueToken("token")).toHaveLength(64);
    expect(readCookieHeader(`simrs_staff=${encodeURIComponent("x")}`, "simrs_staff")).toBe("x");
    expect(readCookieHeader(undefined, "simrs_staff")).toBeNull();
    void clearInternalStaffCookieHeader;
    void clearInternalCsrfCookieHeader;
  });
});

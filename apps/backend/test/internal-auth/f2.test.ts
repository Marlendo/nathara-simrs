/**
 * F2 acceptance tests — login internal, lockout, throttle, rotasi, revoke,
 * CSRF, isolasi pintu, password policy, dan atomicity audit+revoke (L1).
 * Runner: bun test apps/backend/test/internal-auth
 *
 * ZERO dependency baru, ZERO secret/PII nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & ConfigService DI-FAKE (in-memory, $transaction rollback disimulasikan).
 * Hash password memakai Bun.password ASLI (runtime bun test = Bun).
 */

import "reflect-metadata";

import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "bun:test";

import { CsrfGuard } from "../../src/modules/auth/csrf.guard";
import { InternalLoginThrottleGuard } from "../../src/modules/auth/internal-login-throttle.guard";
import { InternalLoginService } from "../../src/modules/auth/internal-login.service";
import { performInternalLogout } from "../../src/modules/auth/internal-logout.util";
import {
  hashInternalPassword,
  validateInternalPasswordPolicy,
  verifyInternalPassword
} from "../../src/modules/auth/internal-password.util";
import {
  hashOpaqueToken,
  internalCsrfCookieHeader,
  internalStaffCookieHeader
} from "../../src/modules/auth/internal-session-cookie.util";
import { InternalSessionService } from "../../src/modules/auth/internal-session.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

const PASS = "S3hat!Pass2026";
const NEW_PASS = "N3w!Passw0rd2026";
const EMAIL = "staf.uji@nathara.test";

type FakeUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId: string | null;
  passwordHash: string | null;
  supabaseSub: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
};

type FakeSession = {
  id: string;
  userId: string;
  refreshToken: string;
  deviceInfo: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: Date;
  createdAt: Date;
  absoluteExpiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

type FakeAudit = Record<string, unknown>;
type FakeAssignment = { userId: string; role: { key: string } };

type State = {
  users: FakeUser[];
  sessions: FakeSession[];
  audits: FakeAudit[];
  assignments: FakeAssignment[];
  failAudit: boolean;
};

function restore(state: State, backup: State): void {
  state.users = backup.users;
  state.sessions = backup.sessions;
  state.audits = backup.audits;
  state.assignments = backup.assignments;
}

function buildPrisma(state: State): Record<string, unknown> {
  return {
    user: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        return (
          state.users.find((u) => {
            if (where.email !== undefined && u.email !== String(where.email).toLowerCase()) return false;
            if (where.supabaseSub === null && u.supabaseSub !== null) return false;
            const ph = where.passwordHash as { not?: unknown } | undefined;
            if (ph?.not === null && u.passwordHash === null) return false;
            return true;
          }) ?? null
        );
      },
      findUnique: async ({ where }: { where: Record<string, unknown> }) => {
        const key = Object.keys(where)[0] as keyof FakeUser;
        return state.users.find((u) => u[key] === where[key]) ?? null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeUser> }) => {
        const row = state.users.find((u) => u.id === where.id);
        if (!row) throw new Error("P2025");
        Object.assign(row, data);
        return row;
      }
    },
    userRole: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        state.assignments.filter((a) => a.userId === where.userId).map((a) => ({ role: a.role }))
    },
    userSession: {
      create: async ({ data }: { data: Partial<FakeSession> }) => {
        const row: FakeSession = {
          id: `sess_${state.sessions.length + 1}`,
          userId: data.userId ?? "",
          refreshToken: data.refreshToken ?? "",
          deviceInfo: data.deviceInfo ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          expiresAt: data.expiresAt ?? new Date(),
          createdAt: data.createdAt ?? new Date(),
          absoluteExpiresAt: data.absoluteExpiresAt ?? null,
          lastUsedAt: data.lastUsedAt ?? null,
          revokedAt: null
        };
        state.sessions.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { id?: string; refreshToken?: string } }) => {
        if (where.refreshToken !== undefined) {
          return state.sessions.find((s) => s.refreshToken === where.refreshToken) ?? null;
        }
        return state.sessions.find((s) => s.id === where.id) ?? null;
      },
      findMany: async ({ where, orderBy }: {
        where: Record<string, unknown>;
        orderBy?: { createdAt?: "asc" | "desc" };
      }) => {
        let rows = state.sessions.filter((s) => {
          if (where.userId !== undefined && s.userId !== where.userId) return false;
          if (where.revokedAt === null && s.revokedAt !== null) return false;
          const idFilter = where.id as { in?: string[] } | undefined;
          if (idFilter?.in && !idFilter.in.includes(s.id)) return false;
          const expiry = where.expiresAt as { gt?: Date } | undefined;
          if (expiry?.gt && s.expiresAt.getTime() <= expiry.gt.getTime()) return false;
          if (Array.isArray(where.OR)) {
            const abs = where.OR[1] as { absoluteExpiresAt?: { gt?: Date } } | undefined;
            if (abs?.absoluteExpiresAt?.gt && s.absoluteExpiresAt &&
                s.absoluteExpiresAt.getTime() <= abs.absoluteExpiresAt.gt.getTime()) return false;
          }
          return true;
        });
        if (orderBy?.createdAt === "desc") rows = [...rows].reverse();
        return rows;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeSession> }) => {
        const row = state.sessions.find((s) => s.id === where.id);
        if (!row) throw new Error("P2025");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<FakeSession> }) => {
        let count = 0;
        for (const s of state.sessions) {
          if (typeof where.id === "string" && s.id !== where.id) continue;
          const idFilter = where.id as { in?: string[] } | undefined;
          if (idFilter?.in && !idFilter.in.includes(s.id)) continue;
          if (where.userId !== undefined && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      }
    },
    auditLog: {
      create: async ({ data }: { data: FakeAudit }) => {
        if (state.failAudit) throw new Error("audit-unavailable");
        state.audits.push(data);
        return data;
      }
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      const backup: State = structuredClone(state);
      const tx = buildPrisma(state);
      try {
        return await fn(tx);
      } catch (error) {
        restore(state, backup);
        throw error;
      }
    }
  };
}

function makeFake(): { state: State; prisma: Record<string, unknown> } {
  const state: State = { users: [], sessions: [], audits: [], assignments: [], failAudit: false };
  return { state, prisma: buildPrisma(state) };
}

function config(values: Record<string, unknown> = {}): ConfigService {
  return { get: (k: string, d?: unknown) => (k in values ? values[k] : d) } as unknown as ConfigService;
}

function setup(overrides: Record<string, unknown> = {}) {
  const fake = makeFake();
  const conf = config({
    INTERNAL_SESSION_IDLE_TTL_S: 1800,
    INTERNAL_SESSION_ABSOLUTE_TTL_S: 28800,
    INTERNAL_SESSION_TOUCH_THROTTLE_S: 60,
    MAX_CONCURRENT_SESSIONS: 3,
    INTERNAL_LOCKOUT_THRESHOLD: 5,
    INTERNAL_LOCKOUT_BASE_S: 900,
    INTERNAL_LOCKOUT_MAX_S: 86400,
    ...overrides
  });
  const sessions = new InternalSessionService(fake.prisma as unknown as PrismaService, conf);
  const login = new InternalLoginService(fake.prisma as unknown as PrismaService, conf, sessions);
  return { ...fake, conf, sessions, login };
}

async function addUser(
  state: State,
  over: Partial<FakeUser> & { password?: string | null; role?: string } = {}
): Promise<FakeUser> {
  const user: FakeUser = {
    id: over.id ?? `usr_${state.users.length + 1}`,
    email: over.email ?? EMAIL,
    name: over.name ?? "Staf Uji",
    status: over.status ?? "ACTIVE",
    hospitalId: over.hospitalId === undefined ? "hospital-A" : over.hospitalId,
    passwordHash: over.password === undefined
      ? await hashInternalPassword(PASS)
      : over.password === null ? null : await hashInternalPassword(over.password),
    supabaseSub: over.supabaseSub ?? null,
    failedLoginAttempts: over.failedLoginAttempts ?? 0,
    lockedUntil: over.lockedUntil ?? null,
    lastLoginAt: null
  };
  state.users.push(user);
  state.assignments.push({ userId: user.id, role: { key: over.role ?? "DOCTOR" } });
  return user;
}

function guardContext(request: Record<string, unknown>) {
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
    getHandler: () => ({}),
    getClass: () => ({})
  };
}

function cookieJar() {
  const headers: string[] = [];
  return {
    headers,
    append(_key: string, value: string) { headers.push(value); }
  };
}

function expectCode(promise: Promise<unknown>, code: string) {
  return promise.then(
    () => { throw new Error(`expected rejection with code=${code}`); },
    (error) => { expect((error as { response?: { code?: string } }).response?.code).toBe(code); return error; }
  );
}

function expectSyncCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect((error as { response?: { code?: string } }).response?.code).toBe(code);
    return;
  }
  throw new Error(`expected throw with code=${code}`);
}

// ───────────────────────────── AT-F2-01 ─────────────────────────────

describe("AT-F2-01 — login sukses: argon2id, cookie, audit actorId lokal", () => {
  it("hash PHC argon2id + simrs_staff/simrs_csrf + audit tanpa password/token", async () => {
    const svc = setup();
    const user = await addUser(svc.state);
    const auth = await svc.login.login({ email: EMAIL, password: PASS, ip: "203.0.113.7" });

    expect(svc.state.users[0]!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyInternalPassword(PASS, svc.state.users[0]!.passwordHash!)).toBe(true);
    expect(svc.state.sessions[0]!.refreshToken).toBe(hashOpaqueToken(auth.token));
    expect(await svc.sessions.findByToken(auth.token)).not.toBeNull();

    const staff = internalStaffCookieHeader(auth.token, 1800);
    const csrf = internalCsrfCookieHeader(auth.csrfToken, 28800);
    expect(staff).toContain("simrs_staff=");
    expect(staff).toContain("HttpOnly");
    expect(staff).toContain("SameSite=Strict");
    expect(csrf).toContain("simrs_csrf=");
    expect(csrf).not.toContain("HttpOnly");

    const audit = svc.state.audits.find((a) => a.action === "LOGIN");
    expect(audit).toBeTruthy();
    expect(audit!.actorId).toBe(user.id);
    expect(audit!.status).toBe("SUCCESS");
    expect(JSON.stringify(audit)).not.toContain(PASS);
    expect(JSON.stringify(audit)).not.toContain(auth.token);
  });
});

// ───────────────────────────── AT-F2-02 ─────────────────────────────

describe("AT-F2-02 — anti-enumerasi + isolasi akun SSO", () => {
  it("email salah / password salah / akun SSO → respons generik identik", async () => {
    const svc = setup();
    const user = await addUser(svc.state);
    const sso = await addUser(svc.state, {
      id: "local-admin", email: "admin@nathara.test", password: null, supabaseSub: "sub-admin", role: "SYSTEM_ADMIN"
    });

    const wrongPass = await expectCode(svc.login.login({ email: EMAIL, password: "Salah!Pass2026" }), "invalid-credentials");
    const unknown = await expectCode(svc.login.login({ email: "tidak.ada@nathara.test", password: "Salah!Pass2026" }), "invalid-credentials");
    const ssoDoor = await expectCode(svc.login.login({ email: sso.email, password: PASS }), "invalid-credentials");
    expect(wrongPass.response).toEqual(unknown.response);
    expect(wrongPass.response).toEqual(ssoDoor.response);

    // Hanya akun internal yang counter-nya berubah.
    expect(user.failedLoginAttempts).toBe(1);
    expect(sso.failedLoginAttempts).toBe(0);
    expect(sso.lockedUntil).toBeNull();
    expect(svc.state.sessions).toHaveLength(0);
  });
});

// ───────────────────────────── AT-F2-03 ─────────────────────────────

describe("AT-F2-03 — lockout 5 gagal → 15 mnt + eskalasi", () => {
  it("gagal ke-5 mengunci 900 dtk; attempt berikutnya 403 account-locked", async () => {
    const svc = setup();
    const user = await addUser(svc.state);
    const now = new Date("2026-12-17T06:00:00.000Z");
    for (let i = 0; i < 5; i += 1) {
      await expectCode(svc.login.login({ email: EMAIL, password: "Salah!Pass2026", now }), "invalid-credentials");
    }
    expect(user.failedLoginAttempts).toBe(5);
    expect(user.lockedUntil!.getTime() - now.getTime()).toBe(15 * 60 * 1000);

    let locked: { retryAfterSeconds?: number } | undefined;
    try {
      await svc.login.login({ email: EMAIL, password: PASS, now });
    } catch (error) {
      locked = error as { retryAfterSeconds?: number };
    }
    expect(locked?.retryAfterSeconds).toBe(900);
    expect((locked as unknown as { response: { code: string } }).response.code).toBe("account-locked");
  });

  it("lockout berulang menaikkan durasi (attempt ke-11 → 30 mnt)", async () => {
    const svc = setup();
    const user = await addUser(svc.state, { failedLoginAttempts: 10, lockedUntil: new Date("2026-12-17T05:00:00Z") });
    const now = new Date("2026-12-17T06:00:00.000Z");
    await expectCode(svc.login.login({ email: EMAIL, password: "Salah!Pass2026", now }), "invalid-credentials");
    expect(user.failedLoginAttempts).toBe(11);
    expect(user.lockedUntil!.getTime() - now.getTime()).toBe(30 * 60 * 1000);
  });
});

// ───────────────────────────── AT-F2-04 ─────────────────────────────

describe("AT-F2-04 — throttle terpisah: akun 5/mnt, IP 10/mnt", () => {
  it("bucket akun penuh di attempt ke-6; bucket IP penuh di attempt ke-11", () => {
    const guard = new InternalLoginThrottleGuard();
    const host = "203.0.113.10";
    const hit = (email: string) => guard.canActivate(guardContext({ ip: host, body: { email }, method: "POST" })) as boolean;

    for (let i = 0; i < 5; i += 1) expect(hit("akun.a@nathara.test")).toBe(true);
    expectSyncCode(() => hit("akun.a@nathara.test"), "too-many-attempts");

    // Email berbeda → bucket akun baru; IP sama tetap terhitung sampai 10.
    for (let i = 0; i < 5; i += 1) expect(hit(`akun.${i}@nathara.test`)).toBe(true);
    expectSyncCode(() => hit("akun.lain@nathara.test"), "too-many-attempts");
  });
});

// ───────────────────────────── AT-F2-05 ─────────────────────────────

describe("AT-F2-05 — rotasi token & CSRF", () => {
  it("token lama dicabut, absolut tidak diperpanjang, CSRF ikut berganti", async () => {
    const svc = setup();
    await addUser(svc.state);
    const first = await svc.login.login({ email: EMAIL, password: PASS });
    const second = await svc.login.refresh(first.session);

    const old = await svc.sessions.findByToken(first.token);
    expect(old?.revokedAt).toBeTruthy();
    await expectCode(Promise.resolve().then(() => svc.sessions.assertUsable(old!)), "session-revoked");

    const current = await svc.sessions.findByToken(second.token);
    expect(current?.revokedAt).toBeNull();
    expect(second.session.absoluteExpiresAt!.getTime()).toBe(first.session.absoluteExpiresAt!.getTime());
    expect(second.csrfToken).not.toBe(first.csrfToken);
  });
});

// ───────────────────────────── AT-F2-06 ─────────────────────────────

describe("AT-F2-06 — list/revoke sesi sendiri", () => {
  it("revoke satu sesi lain & revoke-others; sesi current tidak bisa dicabut via DELETE", async () => {
    const svc = setup();
    const user = await addUser(svc.state);
    const first = await svc.login.login({ email: EMAIL, password: PASS });
    const current = await svc.login.login({ email: EMAIL, password: PASS });

    const list = await svc.login.listSessions(user.id, current.session.id);
    expect(list).toHaveLength(2);
    expect(list.find((s) => s.isCurrent)?.id).toBe(current.session.id);
    expect(JSON.stringify(list)).not.toContain(first.token);

    expect(await svc.login.revokeSession(user.id, first.session.id)).toBe(1);
    expect((await svc.sessions.findByToken(first.token))?.revokedAt).toBeTruthy();
    await expectCode(svc.login.revokeSession(user.id, current.session.id, current.session.id), "validation-failed");

    const third = await svc.login.login({ email: EMAIL, password: PASS });
    expect(await svc.login.revokeOthers(user.id, third.session.id)).toBe(1);
    expect((await svc.sessions.findByToken(current.token))?.revokedAt).toBeTruthy();
    expect((await svc.sessions.findByToken(third.token))?.revokedAt).toBeNull();
  });

  it("S5: login ke-4 mencabut sesi tertua", async () => {
    const svc = setup();
    await addUser(svc.state);
    const sessions = [];
    for (let i = 0; i < 4; i += 1) sessions.push(await svc.login.login({ email: EMAIL, password: PASS }));
    expect((await svc.sessions.findByToken(sessions[0]!.token))?.revokedAt).toBeTruthy();
    expect(svc.state.sessions.filter((s) => s.revokedAt === null)).toHaveLength(3);
  });
});

// ───────────────────────────── AT-F2-07 ─────────────────────────────

describe("AT-F2-07 — CSRF pada endpoint F2", () => {
  const csrf = new CsrfGuard(config({
    APP_URL: "https://simrs.nathara.ac.id",
    CORS_ORIGIN: "https://simrs.nathara.ac.id"
  }));

  it("login tanpa token lolos double-submit tetapi Origin asing → 403", () => {
    const req = { method: "POST", headers: { origin: "https://simrs.nathara.ac.id" } };
    expect(csrf.canActivate(guardContext(req) as never)).toBe(true);
    const bad = { method: "POST", headers: { origin: "https://jahat.example" } };
    expectSyncCode(() => csrf.canActivate(guardContext(bad) as never), "csrf-origin");
  });

  it("refresh/change/sessions mutasi: token beda → 400 csrf-invalid", () => {
    const req = {
      method: "POST",
      headers: { origin: "https://simrs.nathara.ac.id", cookie: "simrs_csrf=abc123", "x-csrf-token": "lain456" }
    };
    expectSyncCode(() => csrf.canActivate(guardContext(req) as never), "csrf-invalid");
  });
});

// ───────────────────────────── AT-F2-08 ─────────────────────────────

describe("AT-F2-08 — password policy + revoke semua sesi lama", () => {
  it("policy 12 char/kompleksitas/umum/reuse; sukses → hash baru + audit CHANGE_PASSWORD", async () => {
    const svc = setup();
    const user = await addUser(svc.state);
    const auth = await svc.login.login({ email: EMAIL, password: PASS });

    for (const weak of ["Pendek1!", "TanpaSimbol1234", "password1234", "S3hat!Pass2026"]) {
      const reason = await validateInternalPasswordPolicy(weak, { email: EMAIL, name: user.name, currentHash: user.passwordHash });
      expect(reason).not.toBeNull();
    }
    await expectCode(
      svc.login.changePassword({
        userId: user.id, session: auth.session, currentPassword: "Salah!Pass2026", newPassword: NEW_PASS
      }),
      "invalid-current-password"
    );
    await expectCode(
      svc.login.changePassword({
        userId: user.id, session: auth.session, currentPassword: PASS, newPassword: "Pendek1!"
      }),
      "password-policy-violation"
    );

    const changed = await svc.login.changePassword({
      userId: user.id, session: auth.session, currentPassword: PASS, newPassword: NEW_PASS
    });
    expect(await verifyInternalPassword(NEW_PASS, user.passwordHash!)).toBe(true);
    expect(await verifyInternalPassword(PASS, user.passwordHash!)).toBe(false);
    expect((await svc.sessions.findByToken(auth.token))?.revokedAt).toBeTruthy();
    expect((await svc.sessions.findByToken(changed.token))?.revokedAt).toBeNull();
    expect(svc.state.audits.some((a) => a.action === "CHANGE_PASSWORD" && a.actorId === user.id && a.status === "SUCCESS")).toBe(true);
  });
});

// ───────────────────────────── AT-F2-09 (L1) ─────────────────────────────

describe("AT-F2-09 — L1: revoke + audit SATU transaksi & cookie selalu dihapus", () => {
  it("logout normal: satu $transaction, sesi dicabut, audit LOGOUT, cookie internal clear, SSO utuh", async () => {
    const svc = setup();
    await addUser(svc.state);
    const auth = await svc.login.login({ email: EMAIL, password: PASS });

    let txCalls = 0;
    const originalTx = svc.prisma.$transaction as <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>;
    (svc.prisma as { $transaction: unknown }).$transaction = async <T>(fn: (tx: unknown) => Promise<T>) => {
      txCalls += 1;
      return originalTx(fn);
    };
    const res = cookieJar();
    const result = await performInternalLogout({
      sessions: svc.sessions,
      cookieHeader: `simrs_staff=${encodeURIComponent(auth.token)}; simrs_sso=v1.abc.sig`,
      res
    });

    expect(result.revoked).toBe(true);
    expect(txCalls).toBe(1);
    expect((await svc.sessions.findByToken(auth.token))?.revokedAt).toBeTruthy();
    expect(svc.state.audits.some((a) => a.action === "LOGOUT" && a.metadata &&
      JSON.stringify(a.metadata).includes(auth.session.id))).toBe(true);
    expect(res.headers.some((h) => h.startsWith("simrs_staff=;"))).toBe(true);
    expect(res.headers.some((h) => h.startsWith("simrs_csrf=;"))).toBe(true);
    expect(res.headers.some((h) => h.startsWith("simrs_sso="))).toBe(false);
  });

  it("audit gagal di dalam transaksi → rollback, fallback revoke tetap jalan, cookie tetap clear", async () => {
    const svc = setup();
    await addUser(svc.state);
    const auth = await svc.login.login({ email: EMAIL, password: PASS });
    svc.state.failAudit = true;
    const auditsBefore = svc.state.audits.length;
    const res = cookieJar();

    const result = await performInternalLogout({
      sessions: svc.sessions,
      cookieHeader: `simrs_staff=${encodeURIComponent(auth.token)}`,
      res
    });
    expect(result.revoked).toBe(true);
    expect((await svc.sessions.findByToken(auth.token))?.revokedAt).toBeTruthy();
    expect(svc.state.audits).toHaveLength(auditsBefore);
    expect(res.headers.some((h) => h.startsWith("simrs_staff=;"))).toBe(true);
  });
});

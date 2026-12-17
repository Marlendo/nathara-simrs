/**
 * sec_simrs_0035 — regresi redaksi field sensitif di AuditLog.metadata.body.
 * Runner: `bun test test/audit-logging/redaction.test.ts` dari apps/backend.
 *
 * ZERO dependency baru, ZERO secret/PII nyata.
 * Semua nilai di bawah adalah string fiktif (bukan kredensial asli).
 */

import "reflect-metadata";

import { describe, expect, it } from "bun:test";

import { AuditLoggingInterceptor } from "../../src/modules/audit-logs/audit-logging.interceptor";

const REDACTED = "***REDACTED***";
const FAKE_SECRET = "FiktifRahasia123";

function makeInterceptor(captured: Array<Record<string, unknown>> = []) {
  const auditService = {
    createLog: (input: Record<string, unknown>) => {
      captured.push(input);
    }
  };
  return {
    interceptor: new AuditLoggingInterceptor(auditService as any),
    captured
  };
}

function sanitize(interceptor: AuditLoggingInterceptor, body: unknown): any {
  return (interceptor as any).sanitizeBody(body);
}

describe("sec_simrs_0035 — redaksi audit metadata.body", () => {
  it("newPassword ter-redact, nilai fiktif tidak tersisa plaintext", () => {
    const { interceptor } = makeInterceptor();
    const out = sanitize(interceptor, {
      token: "dummy-token",
      newPassword: FAKE_SECRET
    });
    expect(out.newPassword).toBe(REDACTED);
    expect(JSON.stringify(out)).not.toContain(FAKE_SECRET);
  });

  it("case-insensitive: NEW_PASSWORD / New-Password / newpassword ikut ter-redact", () => {
    const { interceptor } = makeInterceptor();
    const out = sanitize(interceptor, {
      NEW_PASSWORD: FAKE_SECRET,
      "New-Password": FAKE_SECRET,
      newpassword: FAKE_SECRET
    });
    expect(Object.keys(out)).toHaveLength(3);
    for (const key of Object.keys(out)) expect(out[key]).toBe(REDACTED);
    expect(JSON.stringify(out)).not.toContain(FAKE_SECRET);
  });

  it("deep + nested: password pada object bersarang ikut ter-redact", () => {
    const { interceptor } = makeInterceptor();
    const out = sanitize(interceptor, {
      user: {
        id: "user-1",
        newPassword: FAKE_SECRET,
        profile: { password: FAKE_SECRET }
      },
      keep: "ield-aplikasi"
    });
    expect(out.user.newPassword).toBe(REDACTED);
    expect(out.user.profile.password).toBe(REDACTED);
    expect(out.user.id).toBe("user-1");
    expect(out.keep).toBe("ield-aplikasi");
    expect(JSON.stringify(out)).not.toContain(FAKE_SECRET);
  });

  it("array of objects: tiap elemen di-redact", () => {
    const { interceptor } = makeInterceptor();
    const out = sanitize(interceptor, {
      items: [{ activationToken: FAKE_SECRET }, { confirmPassword: FAKE_SECRET }]
    });
    expect(out.items[0].activationToken).toBe(REDACTED);
    expect(out.items[1].confirmPassword).toBe(REDACTED);
    expect(JSON.stringify(out)).not.toContain(FAKE_SECRET);
  });

  it("semua turunan sensitif (password/token/secret/code/apiKey) ter-redact", () => {
    const { interceptor } = makeInterceptor();
    const out = sanitize(interceptor, {
      password: FAKE_SECRET,
      currentPassword: FAKE_SECRET,
      token: FAKE_SECRET,
      activationToken: FAKE_SECRET,
      access_token: FAKE_SECRET,
      refresh_token: FAKE_SECRET,
      secret: FAKE_SECRET,
      apiKey: FAKE_SECRET,
      code: FAKE_SECRET,
      code_verifier: FAKE_SECRET
    });
    expect(Object.values(out).every((value) => value === REDACTED)).toBe(true);
    expect(JSON.stringify(out)).not.toContain(FAKE_SECRET);
  });

  it("logActivity: metadata audit tidak mengandung newPassword plaintext", () => {
    const { interceptor, captured } = makeInterceptor();
    const req = {
      method: "POST",
      path: "/v1/auth/internal/password/reset",
      query: {},
      body: { token: "dummy-token", newPassword: FAKE_SECRET },
      headers: {},
      get: (name: string) => (name === "user-agent" ? "unit-test" : undefined),
      socket: { remoteAddress: "127.0.0.1" },
      ip: "127.0.0.1",
      user: {
        localUserId: "user-1",
        email: "fake@example.invalid",
        name: "Unit Test"
      }
    };
    (interceptor as any).logActivity(req, 200, {});
    expect(captured).toHaveLength(1);
    const metadata = JSON.stringify(captured[0].metadata);
    expect(metadata).toContain(REDACTED);
    expect(metadata).not.toContain(FAKE_SECRET);
  });

  it("body falsy tetap aman (null/undefined)", () => {
    const { interceptor } = makeInterceptor();
    expect(sanitize(interceptor, null)).toBeUndefined();
    expect(sanitize(interceptor, undefined)).toBeUndefined();
  });
});

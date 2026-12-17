/**
 * @file admin-session.test.ts — [DEV-SIMRS-0031] resolver pintu asli
 *   (`auth-session.ts`) lewat fetch yang di-mock: bukti SSO deterministik menang
 *   bila dua cookie ada (F1 R3/R4), dan jalur internal dipakai hanya bila SSO
 *   tidak menghasilkan sesi. Tanpa DOM/cookie asli/secret/PII.
 */
import { afterEach, describe, expect, it } from "bun:test";

const SESSION_MODULE = "../src/lib/auth-session.ts";
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

type MockRes = { status: number; json?: () => Promise<unknown> };

function mockFetch(handler: (url: string) => MockRes, calls: string[]): void {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    const res = handler(url);
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      json: res.json ?? (async () => ({}))
    };
  }) as typeof fetch;
}

const ssoAdmin = {
  id: "sso.invalid",
  email: "admin@example.invalid",
  name: "Admin Sistem",
  status: "ACTIVE",
  roles: ["SYSTEM_ADMIN"],
  permissions: ["*"],
  ssoPrincipal: "ADMIN_SSO"
};

const internalHospitalAdmin = {
  user: {
    id: "internal.invalid",
    email: "rs@example.invalid",
    name: "Admin RS",
    hospitalId: "hospital.invalid",
    status: "ACTIVE"
  },
  kind: "INTERNAL_STAFF",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["users.read"]
};

async function drive(
  scenario: string,
  handler: (url: string) => MockRes
): Promise<{ sso: unknown; internal: unknown; calls: string[] }> {
  const calls: string[] = [];
  mockFetch(handler, calls);
  // Import ulang per skenario TIDAK cukup: cache ada di api.ts/internal-auth-api.ts
  // yang di-share. `clearAuthSession()` membersihkan keduanya sebelum & sesudah.
  const mod = await import(`${SESSION_MODULE}?scenario=${scenario}`);
  mod.clearAuthSession();
  const result = await mod.resolveHospitalAdminSession();
  mod.clearAuthSession();
  return { ...result, calls };
}

describe("DEV-0031 — resolusi dua pintu deterministik", () => {
  it("dua cookie: SSO menang, pintu internal TIDAK diprobe", async () => {
    const r = await drive("both-doors", (url) =>
      url.includes("/auth/internal/me")
        ? { status: 200, json: async () => internalHospitalAdmin }
        : { status: 200, json: async () => ssoAdmin }
    );
    expect(r.calls).toEqual(["/v1/auth/me"]);
    expect((r.sso as { ssoPrincipal?: string } | null)?.ssoPrincipal).toBe("ADMIN_SSO");
    expect(r.internal).toBe(null);
  });

  it("hanya internal: SSO 401 → internal HOSPITAL_ADMIN dipakai", async () => {
    const r = await drive("internal-only", (url) =>
      url.includes("/auth/internal/me")
        ? { status: 200, json: async () => internalHospitalAdmin }
        : { status: 401 }
    );
    expect(r.calls).toEqual(["/v1/auth/me", "/v1/auth/internal/me"]);
    expect(r.sso).toBe(null);
    expect((r.internal as { roles?: string[] } | null)?.roles).toEqual(["HOSPITAL_ADMIN"]);
  });

  it("tanpa pintu sah: keduanya null (default deny)", async () => {
    const r = await drive("no-door", () => ({ status: 401 }));
    expect(r.calls).toEqual(["/v1/auth/me", "/v1/auth/internal/me"]);
    expect(r.sso).toBe(null);
    expect(r.internal).toBe(null);
  });
});

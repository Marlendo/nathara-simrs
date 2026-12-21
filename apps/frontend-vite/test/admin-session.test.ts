/**
 * @file admin-session.test.ts — [SA-SIMRS-0026 / FASE A] resolver pintu asli
 *   (`ensureActiveSession`) lewat fetch yang di-mock: SSO deterministik menang,
 *   internal HANYA dipakai bila SSO tidak menghasilkan sesi. Tanpa DOM/cookie
 *   asli/secret/PII.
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

const internalStaff = {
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
  handler: (url: string) => MockRes,
  ssoOnly = false
): Promise<{ me: unknown; door: unknown; calls: string[] }> {
  const calls: string[] = [];
  mockFetch(handler, calls);
  // Cache ada di api.ts/internal-auth-api.ts yang di-share — bersihkan sebelum &
  // sesudah tiap skenario.
  const mod = await import(`${SESSION_MODULE}?scenario=${scenario}`);
  mod.clearAuthSession();
  const me = await mod.ensureActiveSession({ ssoOnly });
  const door = mod.getActiveDoor();
  mod.clearAuthSession();
  return { me, door, calls };
}

describe("SA-0026 — resolusi dua pintu deterministik", () => {
  it("dua cookie: SSO menang, pintu internal TIDAK diprobe", async () => {
    const r = await drive("both-doors", (url) =>
      url.includes("/auth/internal/me")
        ? { status: 200, json: async () => internalStaff }
        : { status: 200, json: async () => ssoAdmin }
    );
    expect(r.calls).toEqual(["/v1/auth/me"]);
    expect((r.me as { ssoPrincipal?: string } | null)?.ssoPrincipal).toBe("ADMIN_SSO");
    expect(r.door).toBe("sso");
  });

  it("hanya internal: SSO 401 → internal HOSPITAL_ADMIN dipakai", async () => {
    const r = await drive("internal-only", (url) =>
      url.includes("/auth/internal/me")
        ? { status: 200, json: async () => internalStaff }
        : { status: 401 }
    );
    expect(r.calls).toEqual(["/v1/auth/me", "/v1/auth/internal/me"]);
    expect((r.me as { roles?: string[] } | null)?.roles).toEqual(["HOSPITAL_ADMIN"]);
    expect(r.door).toBe("internal");
  });

  it("tanpa pintu sah: null (default deny)", async () => {
    const r = await drive("no-door", () => ({ status: 401 }));
    expect(r.calls).toEqual(["/v1/auth/me", "/v1/auth/internal/me"]);
    expect(r.me).toBe(null);
    expect(r.door).toBe(null);
  });

  it("ssoOnly: pintu internal tidak diprobe walau SSO 401", async () => {
    const r = await drive(
      "sso-only",
      (url) =>
        url.includes("/auth/internal/me")
          ? { status: 200, json: async () => internalStaff }
          : { status: 401 },
      true
    );
    expect(r.calls).toEqual(["/v1/auth/me"]);
    expect(r.me).toBe(null);
  });
});

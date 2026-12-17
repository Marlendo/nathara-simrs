/**
 * @file session-401-policy.test.ts — SA-SIMRS-0022 F1/F2 regresi.
 * @path apps/frontend-vite/test/session-401-policy.test.ts
 * @description Bukti executable untuk decision table 401 interceptor (api.ts)
 *   dan resolver dua pintu (auth-session.ts). Modul di-import ULANG per skenario
 *   (`?scenario=`) agar state memori `sessionRedirecting`/cache tidak bocor antar
 *   kasus. Fetch/window di-mock: probe memakai fetch native, jadi tidak ada axios
 *   dan tidak ada rekursi. Tanpa DOM, secret, email penuh, atau cookie asli.
 */
import { afterEach, describe, expect, it } from "bun:test";

const API_MODULE = "../src/lib/api.ts";
const AUTH_SESSION_MODULE = "../src/lib/auth-session.ts";

const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: originalWindow
  });
  globalThis.fetch = originalFetch;
});

function setWindow(assign: (url: string) => void, pathname = "/dashboard"): void {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      location: {
        pathname,
        origin: "https://simrs.nathara.ac.id",
        assign
      }
    }
  });
}

function mockFetch(handler: (url: string) => { status: number; json?: () => Promise<unknown> }): void {
  globalThis.fetch = (async (input: unknown) => {
    const res = handler(String(input));
    return { status: res.status, ok: res.status >= 200 && res.status < 300, json: res.json ?? (async () => ({})) };
  }) as typeof fetch;
}

type DriveResult = { assigns: string[]; probeCalls: number; thrown: boolean };

async function drive401(scenario: string, requestPath: string, doorStatus: number): Promise<DriveResult> {
  const assigns: string[] = [];
  let probeCalls = 0;
  setWindow((url) => assigns.push(url));
  mockFetch((url) => {
    if (url.includes("/auth/internal/me")) probeCalls += 1;
    return { status: doorStatus };
  });

  const mod = await import(`${API_MODULE}?scenario=${scenario}`);
  type Rejected = (error: unknown) => Promise<unknown>;
  const handlers = (mod.api.interceptors.response as unknown as {
    handlers: Array<{ rejected?: Rejected }>;
  }).handlers;
  const rejected = handlers.find((h) => typeof h.rejected === "function")?.rejected;
  expect(typeof rejected, "response interceptor terdaftar").toBe("function");

  let thrown = false;
  try {
    await rejected!({
      response: { status: 401, data: { message: "Unauthorized" } },
      config: { url: requestPath }
    });
  } catch {
    thrown = true;
  }
  return { assigns, probeCalls, thrown };
}

describe("SA-0022 F2 — keputusan 401 interceptor (kode asli api.ts)", () => {
  it("pintu internal valid + /auth/me 401 → TIDAK redirect, probe dipanggil", async () => {
    const r = await drive401("auth-me-valid", "/auth/me", 200);
    expect(r.probeCalls).toBe(1);
    expect(r.assigns).toEqual([]);
    expect(r.thrown).toBe(true); // error diteruskan ke caller → ErrorState inline
  });

  it("tanpa pintu valid + /auth/me 401 → redirect /login?next&error=session-invalid", async () => {
    const r = await drive401("auth-me-nodoor", "/auth/me", 401);
    expect(r.probeCalls).toBe(1);
    expect(r.assigns).toHaveLength(1);
    expect(r.assigns[0]).toContain("/login");
    expect(r.assigns[0]).toContain("next=%2Fdashboard");
    expect(r.assigns[0]).toContain("error=session-invalid");
  });

  it("pintu internal valid + 401 data → TIDAK redirect", async () => {
    const r = await drive401("data-valid", "/patients", 200);
    expect(r.probeCalls).toBe(1);
    expect(r.assigns).toEqual([]);
  });

  it("/auth/internal/me 401 → probe dilewati (anti-rekursi) → redirect", async () => {
    // fetch mock tetap 200: bila probe dipanggil, redirect akan dicegah.
    // Fakta probeCalls = 0 membuktikan skip self-probe.
    const r = await drive401("self-probe", "/auth/internal/me", 200);
    expect(r.probeCalls).toBe(0);
    expect(r.assigns).toHaveLength(1);
  });
});

describe("SA-0022 F1 — resolver dua pintu (kode asli auth-session.ts)", () => {
  const ssoUser = {
    id: "u-sso",
    email: "admin@example.invalid",
    name: "Admin SSO",
    roles: ["ADMIN_SSO"],
    permissions: [],
    status: "ACTIVE"
  };
  const internalPayload = {
    user: {
      id: "u-internal",
      email: "staff@example.invalid",
      name: "Staff Internal",
      status: "ACTIVE"
    },
    roles: ["HOSPITAL_ADMIN"],
    permissions: ["patients.read"]
  };

  it("dua cookie → SSO menang deterministik (internal tidak diprobe)", async () => {
    let internalCalls = 0;
    mockFetch((url) => {
      if (url.includes("/auth/me")) return { status: 200, json: async () => ({ success: true, data: ssoUser }) };
      if (url.includes("/auth/internal/me")) {
        internalCalls += 1;
        return { status: 200, json: async () => internalPayload };
      }
      return { status: 404 };
    });

    const mod = await import(`${AUTH_SESSION_MODULE}?dual=sso-${Date.now()}`);
    const user = await mod.fetchActiveSession();
    expect(user?.id).toBe("u-sso");
    expect(internalCalls).toBe(0);
    expect(mod.getActiveDoor()).toBe("sso");
  });

  it("hanya pintu internal → internal dipakai, SSO tetap 401 (tidak dilonggarkan)", async () => {
    mockFetch((url) => {
      if (url.includes("/auth/me")) return { status: 401 };
      if (url.includes("/auth/internal/me")) return { status: 200, json: async () => internalPayload };
      return { status: 404 };
    });

    const mod = await import(`${AUTH_SESSION_MODULE}?dual=internal-${Date.now()}`);
    mod.clearAuthSession(); // api.ts di-share antar import → hapus cache SSO test sebelumnya
    const user = await mod.fetchActiveSession();
    expect(user?.id).toBe("u-internal");
    expect(user?.roles).toContain("HOSPITAL_ADMIN");
    expect(mod.getActiveDoor()).toBe("internal");
  });
});

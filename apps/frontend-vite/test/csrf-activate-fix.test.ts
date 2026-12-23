/**
 * @file csrf-activate-fix.test.ts — DEV-SIMRS-0050: double-submit CSRF pada
 *   SEMUA mutasi axios `api` (termasuk halaman publik /activate & /reset-password).
 * @path apps/frontend-vite/test/csrf-activate-fix.test.ts
 * @description Menguji request interceptor `lib/api.ts` tanpa jaringan (adapter
 *   axios dummy), `lib/csrf.ts` sebagai modul netral (anti circular import),
 *   dan helper sesi internal `internalMutationHeaders()`. TANPA secret/PII:
 *   nilai token di test adalah placeholder, tidak pernah dicetak ke log.
 * @see plan/sa_simrs_0029_activate_400.md §Fix yang Disarankan (1)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { AxiosAdapter } from "axios";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { api } from "../src/lib/api";
import { CSRF_COOKIE, readCsrfToken } from "../src/lib/csrf";
import { internalMutationHeaders } from "../src/lib/internal-auth-api";
import { activateInternalAccount } from "../src/lib/simrs-api";

const SRC = join(import.meta.dir, "../src/lib");
const DUMMY_CSRF = "dummy-csrf-value";

type GlobalWithDoc = { document?: unknown };
const globalWithDoc = globalThis as GlobalWithDoc;
const originalDocument = globalWithDoc.document;
const originalAdapter = api.defaults.adapter;

type Captured = {
  method: string;
  url: string;
  csrf: string | undefined;
  withCredentials: unknown;
};
let captured: Captured[] = [];

function headerValue(headers: unknown, key: string): string | undefined {
  const h = headers as { get?: (k: string) => unknown; [k: string]: unknown } | undefined;
  const direct = h?.[key] ?? h?.[key.toLowerCase()] ?? h?.[key.toUpperCase()];
  const viaGet = typeof h?.get === "function" ? h.get(key) : undefined;
  const raw = viaGet ?? direct;
  return raw === undefined || raw === null ? undefined : String(raw);
}

function setDocumentCookie(cookie: string): void {
  globalWithDoc.document = { cookie };
}

const dummyAdapter: AxiosAdapter = (config) => {
  captured.push({
    method: String(config.method ?? "get").toUpperCase(),
    url: String(config.url ?? ""),
    csrf: headerValue(config.headers, "X-CSRF-Token"),
    withCredentials: config.withCredentials
  });
  return Promise.resolve({
    data: { success: true, data: { message: "ok" } },
    status: 200,
    statusText: "OK",
    headers: {},
    config
  });
};

beforeEach(() => {
  captured = [];
  api.defaults.adapter = dummyAdapter;
});

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  if (originalDocument === undefined) delete globalWithDoc.document;
  else globalWithDoc.document = originalDocument;
});

describe("DEV-SIMRS-0050 — readCsrfToken di modul netral lib/csrf.ts", () => {
  it("membaca simrs_csrf (termasuk URL-encoded) dan TIDAK membaca simrs_staff", () => {
    expect(CSRF_COOKIE).toBe("simrs_csrf");
    setDocumentCookie(`simrs_staff=httponly-tak-boleh-dibaca; simrs_csrf=${encodeURIComponent(DUMMY_CSRF)}`);
    expect(readCsrfToken()).toBe(DUMMY_CSRF);
  });

  it("kembalikan string kosong bila cookie absen", () => {
    setDocumentCookie("simrs_staff=httponly-tak-boleh-dibaca; other=1");
    expect(readCsrfToken()).toBe("");
  });

  it("tidak ada circular import: api.ts ↔ internal-auth-api.ts lewat lib/csrf.ts", () => {
    const apiSrc = readFileSync(join(SRC, "api.ts"), "utf8");
    const internalSrc = readFileSync(join(SRC, "internal-auth-api.ts"), "utf8");
    const csrfSrc = readFileSync(join(SRC, "csrf.ts"), "utf8");
    expect(apiSrc).toContain('from "@/lib/csrf"');
    expect(internalSrc).toContain('from "@/lib/csrf"');
    expect(internalSrc).not.toContain('const CSRF_COOKIE = "simrs_csrf"');
    const csrfCode = csrfSrc
      .split("\n")
      .filter((line) => !line.trim().startsWith("*") && !line.trim().startsWith("/**"))
      .join("\n");
    expect(csrfCode).not.toContain("simrs_staff");
    expect(csrfCode).not.toContain('from "@/lib/api"');
  });
});

describe("DEV-SIMRS-0050 — interceptor axios double-submit pada SEMUA mutasi", () => {
  it("POST/PUT/PATCH/DELETE dengan cookie → X-CSRF-Token terkirim sama dengan cookie", async () => {
    setDocumentCookie(`simrs_csrf=${DUMMY_CSRF}`);
    for (const method of ["post", "put", "patch", "delete"] as const) {
      await api.request({ method, url: "/auth/internal/activate", data: {} });
    }
    expect(captured).toHaveLength(4);
    for (const req of captured) {
      expect(req.csrf).toBe(DUMMY_CSRF);
      expect(req.withCredentials).toBe(true);
    }
  });

  it("safe method GET/HEAD/OPTIONS dengan cookie → TIDAK mengirim X-CSRF-Token", async () => {
    setDocumentCookie(`simrs_csrf=${DUMMY_CSRF}`);
    for (const method of ["get", "head", "options"] as const) {
      await api.request({ method, url: "/auth/internal/me" });
    }
    expect(captured).toHaveLength(3);
    for (const req of captured) expect(req.csrf).toBeUndefined();
  });

  it("mutasi TANPA cookie → TIDAK ada header X-CSRF-Token", async () => {
    setDocumentCookie("other=1");
    await api.post("/auth/internal/activate", { token: "dummy", newPassword: "dummy" });
    expect(captured).toHaveLength(1);
    expect(captured[0]!.csrf).toBeUndefined();
    expect(captured[0]!.withCredentials).toBe(true);
  });
});

describe("DEV-SIMRS-0050 — halaman /activate dengan cookie yatim", () => {
  it("activateInternalAccount mengirim double-submit → bukan 400 csrf-invalid", async () => {
    // Cookie simrs_csrf tersisa tanpa sesi simrs_staff (kasus bug SA-0029).
    setDocumentCookie(`simrs_csrf=${DUMMY_CSRF}`);
    const result = await activateInternalAccount("dummy-activation-token", "DummyPassw0rd!123");
    expect(result.message).toBe("ok");
    expect(captured).toHaveLength(1);
    expect(captured[0]!.method).toBe("POST");
    expect(captured[0]!.url).toBe("/auth/internal/activate");
    expect(captured[0]!.csrf).toBe(DUMMY_CSRF);
  });
});

describe("DEV-SIMRS-0050 — route internal ber-sesi tetap double-submit ketat (FE helper)", () => {
  it("internalMutationHeaders mengirim header bila cookie ada, absen bila tidak ada", () => {
    setDocumentCookie(`simrs_staff=httponly; simrs_csrf=${DUMMY_CSRF}`);
    expect(internalMutationHeaders()["X-CSRF-Token"]).toBe(DUMMY_CSRF);
    expect(internalMutationHeaders({ accept: "application/json" })["X-CSRF-Token"]).toBe(DUMMY_CSRF);
    setDocumentCookie("simrs_staff=httponly");
    expect(internalMutationHeaders()["X-CSRF-Token"]).toBeUndefined();
  });
});

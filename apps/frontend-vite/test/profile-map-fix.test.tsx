/**
 * @file profile-map-fix.test.tsx — [DEV-SIMRS-0055] regresi "m.map is not a function"
 *   di `/dashboard/profile` (tombol "Kelola akun saya", akun HOSPITAL_ADMIN).
 * @description Murni (tanpa browser/secret/PII). Memastikan daftar sesi dan
 *   peran selalu dinormalisasi ke array sebelum `.map`, baik untuk bentuk
 *   array maupun bentuk non-array/envelope lama; render halaman tidak crash.
 */
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { fetchInternalMe } from "../src/lib/internal-auth-api";
import { listInternalSessions, type InternalSessionView } from "../src/lib/internal-profile-api";
import { canAccessEntry, NAV_BY_ID } from "../src/lib/nav/registry";
import type { AuthUser } from "../src/lib/types";
import DashboardProfilePage from "../src/routes/dashboard-profile";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const SESSION: InternalSessionView = {
  id: "sess.invalid",
  deviceInfo: "Chromium/UAT",
  createdAt: "2026-12-23T10:00:00.000Z",
  expiresAt: "2026-12-24T10:00:00.000Z",
  lastUsedAt: null,
  isCurrent: true
};

const HA: AuthUser = {
  id: "u.ha.invalid",
  email: "ha@example.invalid",
  name: "Hospital Admin",
  status: "ACTIVE",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["hospitals.read", "users.read"],
  hospitalId: "h.invalid"
};

const ADMIN_SSO: AuthUser = {
  id: "u.sso.invalid",
  email: "admin@example.invalid",
  name: "System Admin",
  status: "ACTIVE",
  roles: ["SYSTEM_ADMIN"],
  permissions: ["*"],
  ssoPrincipal: "ADMIN_SSO"
};

function mockFetchOnce(body: unknown): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" }
    })) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

function renderProfile(me: AuthUser, sessions: unknown): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["internal-profile"], me);
  client.setQueryData(["internal-sessions"], sessions);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DashboardProfilePage />
    </QueryClientProvider>
  );
}

describe("DEV-SIMRS-0055 — /dashboard/profile tidak crash pada .map", () => {
  it("normalisasi FE memakai Array.isArray untuk roles & sessions + empty state", () => {
    const page = read("../src/routes/dashboard-profile.tsx");
    expect(page).toContain("const roles = Array.isArray(me.roles) ? me.roles : []");
    expect(page).toContain("const sessions = Array.isArray(sessionsQuery.data) ? sessionsQuery.data : []");
    expect(page).toContain("Tidak ada sesi aktif lain.");
  });

  it("BE /auth/internal/sessions tidak lagi double-wrap data", () => {
    const controller = readFileSync(
      new URL("../../../apps/backend/src/modules/auth/internal-auth.controller.ts", import.meta.url),
      "utf8"
    );
    expect(controller).toContain("return this.loginService.listSessions(req.user.userId, req.internalSession.id);");
    expect(controller).not.toContain("data: await this.loginService.listSessions(");
  });

  it("listInternalSessions mengembalikan array untuk array, double-wrap, items, dan non-array", async () => {
    const cases: Array<[string, unknown, number]> = [
      ["envelope baru {success,data:[...]}", { success: true, data: [SESSION] }, 1],
      ["envelope legacy double-wrap {success,data:{data:[...]}}", { success: true, data: { data: [SESSION] } }, 1],
      ["payload {data:[...]}", { data: [SESSION] }, 1],
      ["{items:[...]}", { success: true, data: { items: [SESSION] } }, 1],
      ["array langsung", [SESSION], 1],
      ["data null", { success: true, data: null }, 0],
      ["data object kosong", { success: true, data: {} }, 0],
      ["data string", { success: true, data: "invalid" }, 0],
      ["array berisi item invalid", [SESSION, null, 42], 1]
    ];
    for (const [label, payload, expected] of cases) {
      const restore = mockFetchOnce(payload);
      try {
        const list = await listInternalSessions();
        expect(Array.isArray(list), label).toBe(true);
        expect(list.length, label).toBe(expected);
      } finally {
        restore();
      }
    }
  });

  it("fetchInternalMe menormalkan roles/permissions non-array (HOSPITAL_ADMIN & ADMIN_SSO)", async () => {
    for (const [label, user] of [
      ["HOSPITAL_ADMIN", HA],
      ["ADMIN_SSO", ADMIN_SSO]
    ] as const) {
      for (const bad of ["HOSPITAL_ADMIN", { HOSPITAL_ADMIN: true }, null]) {
        const restore = mockFetchOnce({
          success: true,
          data: {
            kind: user.ssoPrincipal ? "SSO" : "INTERNAL_STAFF",
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              status: "ACTIVE"
            },
            roles: bad,
            permissions: bad
          }
        });
        try {
          const me = await fetchInternalMe();
          expect(me, `${label} / ${String(bad)}`).not.toBeNull();
          expect(Array.isArray(me!.roles), label).toBe(true);
          expect(Array.isArray(me!.permissions), label).toBe(true);
          expect(me!.roles, label).toEqual([]);
          expect(me!.permissions, label).toEqual([]);
        } finally {
          restore();
        }
      }
    }
  });

  it("render halaman profile tanpa crash untuk roles/sessions array maupun non-array, HOSPITAL_ADMIN & ADMIN_SSO", () => {
    const principals: Array<[string, AuthUser]> = [
      ["HOSPITAL_ADMIN", HA],
      ["ADMIN_SSO", ADMIN_SSO]
    ];
    // Cache query diisi langsung (tanpa lewat listInternalSessions) untuk menguji
    // pertahanan komponen: hanya array yang dirender, bentuk lain → empty state.
    const sessionShapes: Array<[string, unknown, boolean]> = [
      ["array sesi", [SESSION], false],
      ["double-wrap {data:{data:[...]}}", { success: true, data: { data: [SESSION] } }, true],
      ["{items:[...]}", { success: true, data: { items: [SESSION] } }, true],
      ["object kosong", { success: true, data: {} }, true],
      ["null", null, true],
      ["string", "not-an-array", true]
    ];
    const roleShapes: Array<[string, unknown]> = [
      ["array role", ["HOSPITAL_ADMIN"]],
      ["role string", "HOSPITAL_ADMIN"],
      ["role object", { HOSPITAL_ADMIN: true }],
      ["role null", null]
    ];

    for (const [principalLabel, principal] of principals) {
      for (const [roleLabel, roles] of roleShapes) {
        const me = { ...principal, roles } as unknown as AuthUser;
        for (const [sessionLabel, sessions, expectEmpty] of sessionShapes) {
          const html = renderProfile(me, sessions);
          expect(html, `${principalLabel}/${roleLabel}/${sessionLabel}`).toContain("Akun Saya");
          expect(html, `${principalLabel}/${roleLabel}/${sessionLabel}`).toContain("Sesi Aktif");
          if (expectEmpty) {
            expect(html, `${principalLabel}/${roleLabel}/${sessionLabel}`).toContain("Tidak ada sesi aktif lain.");
          } else {
            expect(html, `${principalLabel}/${roleLabel}/${sessionLabel}`).toContain("Chromium/UAT");
          }
        }
      }
    }
  });

  it("guard profile tetap: HOSPITAL_ADMIN diizinkan, ADMIN_SSO ditolak (kontrak tak diubah)", () => {
    expect(canAccessEntry(HA, NAV_BY_ID["profile"])).toBe(true);
    expect(canAccessEntry(ADMIN_SSO, NAV_BY_ID["profile"])).toBe(false);
  });
});

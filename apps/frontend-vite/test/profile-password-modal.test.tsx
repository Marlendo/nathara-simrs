/**
 * @file profile-password-modal.test.tsx — [DEV-SIMRS-0058] regresi modal
 *   "Ganti Password Internal" di `/dashboard/profile`.
 * @description Murni (tanpa browser/secret/PII). Menguji reducer state modal,
 *   sanitasi pesan error, wiring a11y/close-lock, keamanan kredensial, dan
 *   render halaman (profile-map-fix + profile-padding tetap pass).
 */
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { changeInternalPassword } from "../src/lib/internal-profile-api";
import {
  initialPasswordModalState,
  isPasswordModalCloseLocked,
  PASSWORD_MODAL_STATUSES,
  PASSWORD_MODAL_SUCCESS_MESSAGE,
  passwordModalAriaBusy,
  passwordModalFeedbackRole,
  passwordModalReducer,
  sanitizePasswordErrorMessage
} from "../src/lib/profile-password-modal";
import type { AuthUser } from "../src/lib/types";
import DashboardProfilePage from "../src/routes/dashboard-profile";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const PAGE_PATH = "../src/routes/dashboard-profile.tsx";
const STATE_PATH = "../src/lib/profile-password-modal.ts";
const API_PATH = "../src/lib/internal-profile-api.ts";

const ME: AuthUser = {
  id: "u.modal.invalid",
  email: "modal@example.invalid",
  name: "Profile Modal",
  status: "ACTIVE",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["hospitals.read"],
  hospitalId: "h.invalid"
};

// Placeholder non-kredensial — BUKAN password nyata.
const PLACEHOLDER_CURRENT = "<current-placeholder>";
const PLACEHOLDER_NEW = "<new-placeholder-value>";

function renderProfile(): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["internal-profile"], ME);
  client.setQueryData(["internal-sessions"], []);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DashboardProfilePage />
    </QueryClientProvider>
  );
}

describe("DEV-SIMRS-0058 — state modal eksplisit idle → loading → success|error", () => {
  it("kontrak state murni & transisi lengkap", () => {
    expect(PASSWORD_MODAL_STATUSES).toEqual(["idle", "loading", "success", "error"]);
    expect(initialPasswordModalState()).toEqual({ open: false, status: "idle", error: null });
    expect(passwordModalFeedbackRole("idle")).toBeNull();
    expect(passwordModalFeedbackRole("loading")).toBeNull();
    expect(passwordModalFeedbackRole("success")).toBe("status");
    expect(passwordModalFeedbackRole("error")).toBe("alert");
  });

  it("tombol aksi membuka modal (idle → open), lalu loading → success → tutup manual", () => {
    let state = passwordModalReducer(initialPasswordModalState(), { type: "OPEN" });
    expect(state).toEqual({ open: true, status: "idle", error: null });
    expect(isPasswordModalCloseLocked(state)).toBe(false);
    expect(passwordModalAriaBusy(state)).toBe(false);

    state = passwordModalReducer(state, { type: "LOADING" });
    expect(state.status).toBe("loading");
    expect(isPasswordModalCloseLocked(state)).toBe(true);
    expect(passwordModalAriaBusy(state)).toBe(true);

    state = passwordModalReducer(state, { type: "SUCCESS" });
    expect(state).toEqual({ open: true, status: "success", error: null });
    expect(isPasswordModalCloseLocked(state)).toBe(false);
    expect(passwordModalAriaBusy(state)).toBe(false);
    expect(passwordModalFeedbackRole(state.status)).toBe("status");

    // Sukses tidak auto-close — pengguna menutup manual.
    expect(state.open).toBe(true);
    state = passwordModalReducer(state, { type: "CLOSE" });
    expect(state).toEqual(initialPasswordModalState());
  });

  it("close terkunci saat loading (X / ESC / overlay / klik luar / Batal)", () => {
    const loading = passwordModalReducer(
      passwordModalReducer(initialPasswordModalState(), { type: "OPEN" }),
      { type: "LOADING" }
    );
    expect(passwordModalReducer(loading, { type: "CLOSE" })).toBe(loading);
    expect(passwordModalReducer(loading, { type: "OPEN" })).toBe(loading);
    expect(passwordModalReducer(loading, { type: "ERROR", message: "Kebijakan password tidak terpenuhi" })).not.toBe(
      loading
    );
  });

  it("error tampil inline, bisa retry loading → success; transisi invalid diabaikan", () => {
    let state = passwordModalReducer(initialPasswordModalState(), { type: "OPEN" });
    expect(passwordModalReducer(state, { type: "SUCCESS" })).toBe(state);
    expect(passwordModalReducer(state, { type: "ERROR", message: "x" })).toBe(state);

    state = passwordModalReducer(state, { type: "LOADING" });
    state = passwordModalReducer(state, {
      type: "ERROR",
      message: "Kebijakan password tidak terpenuhi: minimal 12 karakter"
    });
    expect(state.status).toBe("error");
    expect(passwordModalFeedbackRole(state.status)).toBe("alert");
    expect(state.error).toBe("Kebijakan password tidak terpenuhi: minimal 12 karakter");
    expect(isPasswordModalCloseLocked(state)).toBe(false);

    state = passwordModalReducer(state, { type: "LOADING" });
    expect(state).toMatchObject({ open: true, status: "loading", error: null });
    state = passwordModalReducer(state, { type: "SUCCESS" });
    expect(state).toMatchObject({ open: true, status: "success", error: null });
  });

  it("sanitasi pesan error: policy tampil, detail internal disembunyikan", () => {
    expect(sanitizePasswordErrorMessage("Password saat ini tidak valid")).toBe(
      "Password saat ini tidak valid"
    );
    expect(
      sanitizePasswordErrorMessage("Kebijakan password tidak terpenuhi: minimal 12 karakter")
    ).toBe("Kebijakan password tidak terpenuhi: minimal 12 karakter");
    expect(sanitizePasswordErrorMessage("Terlalu banyak percobaan")).toBe(
      "Terlalu banyak percobaan"
    );

    const fallback = "Gagal mengubah password. Periksa kembali dan coba lagi.";
    for (const raw of [
      "",
      null,
      undefined,
      "Internal server error",
      "Prisma P2002 on users.email",
      "stack trace at /home/marlendo/nathara/nathara-simrs/src/app.ts:12",
      "GET /v1/auth/internal/password/change failed",
      "SELECT * FROM \"User\" WHERE passwordHash = ...",
      "line1\nline2",
      "x".repeat(200)
    ]) {
      expect(sanitizePasswordErrorMessage(raw), String(raw)).toBe(fallback);
    }
    expect(PASSWORD_MODAL_SUCCESS_MESSAGE).toContain("sesi lain telah dicabut");
  });
});

describe("DEV-SIMRS-0058 — wiring FE, a11y, dan keamanan kredensial", () => {
  it("card memakai tombol aksi, form inline dihapus, modal Dialog Radix terpasang", () => {
    const page = read(PAGE_PATH);
    expect(page).toContain('import { useReducer, useRef, useState } from "react";');
    expect(page).toContain('from "@/components/ui/dialog"');
    expect(page).toContain("<Dialog");
    expect(page).toContain("<DialogContent");
    expect(page).toContain("<Button type=\"button\" onClick={openPasswordModal} disabled={closeLocked}>");
    expect(page).toContain("Ganti Password");
    expect(page).toContain("open={passwordModal.open}");
    expect(page).not.toContain("Simpan Password");
    expect(page.match(/<form\b/g)?.length).toBe(1);
  });

  it("aria-busy, close lock (X/ESC/overlay/klik luar/Batal), role=alert/status, fokus field pertama", () => {
    const page = read(PAGE_PATH);
    expect(page).toContain("aria-busy={passwordModalAriaBusy(passwordModal)}");
    expect(page).toContain("closeDisabled={closeLocked}");
    expect(page).toContain("onEscapeKeyDown={lockPasswordModalClose}");
    expect(page).toContain("onPointerDownOutside={lockPasswordModalClose}");
    expect(page).toContain("onInteractOutside={lockPasswordModalClose}");
    expect(page).toContain("onOpenAutoFocus={(event) => {");
    expect(page).toContain("currentPasswordRef.current?.focus();");
    expect(page).toContain("ref={currentPasswordRef}");
    expect(page).toContain("role={feedbackRole}");
    expect(page).toContain("feedbackRole === \"alert\" ? passwordModal.error : PASSWORD_MODAL_SUCCESS_MESSAGE");
    expect(page).toContain("disabled={closeLocked}");
    expect(page).toContain("aria-busy={closeLocked}");
    expect(page).toContain("{closeLocked ? \"Menyimpan…\" : \"Simpan\"}");
    expect(page).toContain("{passwordModal.status === \"success\" ? \"Selesai\" : \"Batal\"}");
    expect(read("../src/components/ui/dialog.tsx")).toContain("disabled={closeDisabled}");
  });

  it("field password memory-only, dikosongkan setelah submit (sukses maupun error), tanpa storage/console", () => {
    const page = read(PAGE_PATH);
    const state = read(STATE_PATH);
    expect(page).toContain("type=\"password\"");
    expect(page).toContain("autoComplete=\"current-password\"");
    expect(page).toContain("autoComplete=\"new-password\"");
    expect(page).toContain("minLength={12}");
    expect(page).toContain("onSettled: () => {");
    expect(page).toContain("setCurrentPassword(\"\");");
    expect(page).toContain("setNewPassword(\"\");");
    expect(page).toContain("event.preventDefault();");
    for (const content of [page, state]) {
      expect(content).not.toContain("localStorage");
      expect(content).not.toContain("sessionStorage");
      expect(content).not.toContain("console.log");
      expect(content).not.toContain("URLSearchParams");
    }
    expect(page).not.toContain("window.location.assign(\"/dashboard/profile?");
  });

  it("mutasi memakai jalur existing changeInternalPassword / internalMutationHeaders / CSRF", () => {
    const page = read(PAGE_PATH);
    const api = read(API_PATH);
    expect(page).toContain("changeInternalPassword(currentPassword, newPassword)");
    expect(page).toContain("onMutate: () => dispatchPasswordModal({ type: \"LOADING\" })");
    expect(page).toContain("dispatchPasswordModal({ type: \"SUCCESS\" })");
    expect(page).toContain("dispatchPasswordModal({ type: \"ERROR\", message: error.message })");
    expect(page).toContain("queryClient.invalidateQueries({ queryKey: [\"internal-sessions\"] })");
    expect(api).toContain("headers: internalMutationHeaders({ \"content-type\": \"application/json\" })");
    expect(api).toContain("method: \"POST\"");
    expect(api).toContain("body: JSON.stringify({ currentPassword, newPassword })");
    expect(api).toContain("/v1/auth/internal/password/change");
    expect(api).not.toContain("${currentPassword}");
    expect(api).not.toContain("${newPassword}");
  });

  it("changeInternalPassword mengirim kredensial hanya di body POST, bukan URL/query", async () => {
    const original = globalThis.fetch;
    let captured: { url: string; init: RequestInit } | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: String(input), init: init ?? {} };
      return new Response(JSON.stringify({ success: true, data: { message: "ok" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }) as typeof fetch;
    try {
      await changeInternalPassword(PLACEHOLDER_CURRENT, PLACEHOLDER_NEW);
      expect(captured).not.toBeNull();
      expect(captured!.url).toBe("/v1/auth/internal/password/change");
      expect(captured!.url).not.toContain(PLACEHOLDER_CURRENT);
      expect(captured!.url).not.toContain(PLACEHOLDER_NEW);
      expect(captured!.init.method).toBe("POST");
      expect(captured!.init.body).toBe(
        JSON.stringify({ currentPassword: PLACEHOLDER_CURRENT, newPassword: PLACEHOLDER_NEW })
      );
    } finally {
      globalThis.fetch = original;
    }
  });

  it("readError menangkap pesan policy dari envelope error global tanpa detail internal", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: {
            status: 400,
            code: "password-policy-violation",
            message: "Kebijakan password tidak terpenuhi: minimal 12 karakter",
            path: "/v1/auth/internal/password/change",
            timestamp: "2026-12-24T00:00:00.000Z"
          }
        }),
        { status: 400, headers: { "content-type": "application/json" } }
      )) as typeof fetch;
    try {
      let caught: unknown = null;
      try {
        await changeInternalPassword(PLACEHOLDER_CURRENT, PLACEHOLDER_NEW);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toBe(
        "Kebijakan password tidak terpenuhi: minimal 12 karakter"
      );
      expect((caught as Error).message).not.toContain("/v1/");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("DEV-SIMRS-0058 — render 0 regresi (0055 + 0057)", () => {
  it("halaman render tanpa crash, kartu Ganti Password berisi tombol, PageContainer tetap 3 pasang", () => {
    const html = renderProfile();
    expect(html).toContain("Akun Saya");
    expect(html).toContain("Sesi Aktif");
    expect(html).toContain("Tidak ada sesi aktif lain.");
    expect(html).toContain("Ganti Password Internal");
    expect(html).toContain("Ganti Password</button>");
    expect(html).not.toContain('type="password"');
    expect(html).toContain('class="mx-auto w-full space-y-6 px-4 py-6 md:px-6 max-w-[1600px]"');

    const page = read(PAGE_PATH);
    expect(page.match(/<PageContainer>/g)?.length).toBe(3);
    expect(page.match(/<\/PageContainer>/g)?.length).toBe(3);
    expect(page).not.toContain('<div className="space-y-6">');
    expect(page).toContain("const roles = Array.isArray(me.roles) ? me.roles : []");
    expect(page).toContain("const sessions = Array.isArray(sessionsQuery.data) ? sessionsQuery.data : []");
  });
});

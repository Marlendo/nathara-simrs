/**
 * SA-SIMRS-0024 / DEV-SIMRS-0038 — FE acceptance: modal state machine,
 * invite HOSPITAL_ADMIN-only + RS wajib, toggle peran RS, tanpa persistensi.
 *
 * Runner: `bun test apps/frontend-vite/test/hospital-roles-modal.test.ts`
 * ZERO dependency baru. Pemeriksaan wiring memakai source scan (pola test FE existing).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import { actionStateOf } from "../src/hooks/use-action-modal";

const SRC = join(import.meta.dir, "../src");
function read(relative: string): string {
  return readFileSync(join(SRC, relative), "utf8");
}

// ───────────────────────────── 1. State machine ─────────────────────────────

describe("SA-SIMRS-0024 — ActionDialog/useActionModal state machine", () => {
  it("idle → loading → success | error → reset idle", () => {
    const idle = actionStateOf<string>({ isPending: false, isSuccess: false, isError: false }, undefined, null);
    expect(idle).toEqual({ phase: "idle" });

    const loading = actionStateOf<string>({ isPending: true, isSuccess: false, isError: false }, undefined, null);
    expect(loading).toEqual({ phase: "loading" });

    const success = actionStateOf<string>({ isPending: false, isSuccess: true, isError: false }, "ok", null);
    expect(success).toEqual({ phase: "success", result: "ok" });

    const error = actionStateOf<string>(
      { isPending: false, isSuccess: false, isError: true },
      undefined,
      new Error("ditolak")
    );
    expect(error.phase).toBe("error");
    if (error.phase === "error") expect(error.message).toBe("ditolak");

    expect(actionStateOf<string>({ isPending: false, isSuccess: false, isError: false }, undefined, null)).toEqual({
      phase: "idle"
    });
  });

  it("ActionDialog aksesibel: aria-busy, role=alert/status, close dikunci saat loading", () => {
    const dialog = read("components/shared/feedback/action-dialog.tsx");
    expect(dialog).toContain('aria-busy={busy}');
    expect(dialog).toContain('role="alert"');
    expect(dialog).toContain('role="status"');
    expect(dialog).toContain('aria-live="assertive"');
    expect(dialog).toContain('aria-live="polite"');
    expect(dialog).toContain("onEscapeKeyDown");
    expect(dialog).toContain("onInteractOutside");
    expect(dialog).toContain("event.preventDefault()");
    expect(dialog).toContain("DialogTitle");
    expect(dialog).toContain("DialogDescription");
    expect(dialog).toContain("cancelLabel");
    expect(dialog).toContain("retryLabel");
  });

  it("TANPA localStorage/sessionStorage/history/console pada file modal", () => {
    for (const file of [
      "components/shared/feedback/action-dialog.tsx",
      "hooks/use-action-modal.ts",
      "routes/admin.tsx",
      "routes/hospital-admin-roles.tsx",
      "routes/hospital-admin-staff.tsx"
    ]) {
      const code = read(file);
      for (const banned of ["localStorage", "sessionStorage", "history.", "console.", "window.history"]) {
        expect(code.includes(banned)).toBe(false);
      }
    }
  });
});

// ───────────────────────────── 2. Invite ─────────────────────────────

describe("SA-SIMRS-0024 — /system-admin/users invite HOSPITAL_ADMIN-only", () => {
  const page = read("routes/admin.tsx");

  it("hanya mengirim HOSPITAL_ADMIN dan RS wajib", () => {
    expect(page).toContain('SSO_INVITE_ROLE_KEY = "HOSPITAL_ADMIN"');
    expect(page).toContain("roleKeys: [SSO_INVITE_ROLE_KEY]");
    expect(page).toContain('hospitalId: z.string().min(1, "Rumah sakit wajib dipilih")');
    expect(page).toContain("hospitalId: values.hospitalId");
    // Tidakada lagi multi-select role bebas di invite.
    expect(page).not.toContain("inviteRoles");
  });

  it("semua kartu aksi memakai ActionDialog", () => {
    expect((page.match(/<ActionDialog/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(page).toContain("useActionModal(");
  });
});

// ───────────────────────────── 3. Toggle peran RS ─────────────────────────────

describe("SA-SIMRS-0024 — halaman & API toggle peran RS", () => {
  it("API internal tidak mengirim hospitalId dari FE", () => {
    const api = read("lib/hospital-admin-api.ts");
    expect(api).toContain('"/auth/internal/hospital-roles"');
    expect(api).toContain("/auth/internal/hospital-roles/${encodeURIComponent(roleId)}");
    const toggle = api.slice(api.indexOf("export async function setHospitalRoleEnabled"));
    expect(toggle).toContain("{ enabled }");
    expect(toggle).not.toContain("hospitalId");
  });

  it("route /hospital-admin/roles di bawah guard internal + nav tersedia", () => {
    const router = read("router.tsx");
    expect(router).toContain('path: "roles", component: HospitalAdminRolesPage');
    expect(router).toContain("hospitalAdminLayoutRoute.addChildren([");
    const layout = router.slice(router.indexOf("hospitalAdminLayoutRoute.addChildren(["));
    expect(layout.indexOf("hospitalAdminRolesRoute")).toBeLessThan(layout.indexOf("]);"));
    const shell = read("components/dashboard-shell.tsx");
    expect(shell).toContain('href: `${base}/roles`');
  });

  it("halaman roles memakai state machine + endpoint internal", () => {
    const page = read("routes/hospital-admin-roles.tsx");
    expect(page).toContain("listHospitalRoles");
    expect(page).toContain("setHospitalRoleEnabled");
    expect(page).toContain("<ActionDialog");
    expect(page).toContain("useActionModal(");
    expect(page).toContain("role.pinned");
  });
});

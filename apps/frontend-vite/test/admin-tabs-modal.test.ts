/**
 * DEV-SIMRS-0047 — tab Pengguna/Peran & modal aksi di halaman "Pengguna & Peran".
 * Runner: bun test apps/frontend-vite/test/admin-tabs-modal.test.ts
 *
 * Murni: reducer state + wiring statis, tanpa DOM/fetch nyata/secret/PII.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import {
  ADMIN_MODAL_KINDS,
  ADMIN_MODAL_STATUSES,
  ADMIN_TABS,
  adminModalReducer,
  canOpenAdminModal,
  initialAdminModalState,
  isAdminModalKind,
  isAdminTab,
  isModalCloseLocked,
  modalAriaBusy,
  modalFeedbackRole
} from "../src/lib/admin/users-roles-ui";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const admin = read("../src/routes/admin.tsx");
const dialog = read("../src/components/ui/dialog.tsx");
const tabs = read("../src/components/ui/tabs.tsx");

describe("DEV-0047 — tab Pengguna | Peran", () => {
  it("hanya dua tab valid dan validasi nilai Radix", () => {
    expect(ADMIN_TABS).toEqual(["users", "roles"]);
    expect(isAdminTab("users")).toBe(true);
    expect(isAdminTab("roles")).toBe(true);
    expect(isAdminTab("unknown")).toBe(false);
    expect(isAdminTab("")).toBe(false);
  });

  it("halaman memakai Tabs controlled, bukan dua card berdampingan", () => {
    expect(admin).toContain('from "@/components/ui/tabs"');
    expect(admin).toContain("<Tabs");
    expect(admin).toContain("<TabsList");
    expect(admin).toContain('<TabsTrigger value="users">Pengguna</TabsTrigger>');
    expect(admin).toContain('<TabsTrigger value="roles">Peran</TabsTrigger>');
    expect(admin).toContain('<TabsContent value="users"');
    expect(admin).toContain('<TabsContent value="roles"');
    expect(admin).toContain('value={activeTab}');
    expect(admin).toContain("onValueChange={(value) => {\n          if (isAdminTab(value)) setActiveTab(value);");
    expect(admin).not.toContain("lg:grid-cols-2");
    expect(tabs).toContain("TabsPrimitive.Root");
    expect(tabs).toContain("TabsPrimitive.List");
    expect(tabs).toContain("TabsPrimitive.Trigger");
    expect(tabs).toContain("TabsPrimitive.Content");
  });

  it("konten tab Pengguna dan Peran masing-masing punya daftar + tombol aksi", () => {
    const usersTab = admin.slice(admin.indexOf('<TabsContent value="users"'), admin.indexOf('<TabsContent value="roles"'));
    const rolesTab = admin.slice(admin.indexOf('<TabsContent value="roles"'), admin.indexOf("{/* Modal: Tambah pengguna */}"));
    expect(usersTab).toContain("Tambah pengguna");
    expect(usersTab).toContain("<DataTable");
    expect(usersTab).toContain("Cari pengguna…");
    expect(rolesTab).toContain("Tambah peran");
    expect(rolesTab).toContain("Ubah izin peran");
    expect(rolesTab).toContain("<DataTable");
    expect(rolesTab).toContain("Cari peran…");
  });
});

describe("DEV-0047 — state modal idle/loading/success/error", () => {
  it("kontrak state lengkap & murni", () => {
    expect(ADMIN_MODAL_KINDS).toEqual([
      "invite",
      "createRole",
      "editPermissions",
      "editUser",
      "resetPassword"
    ]);
    expect(ADMIN_MODAL_STATUSES).toEqual(["idle", "loading", "success", "error"]);
    expect(initialAdminModalState()).toEqual({ kind: null, status: "idle", error: null });
    expect(isAdminModalKind("invite")).toBe(true);
    expect(isAdminModalKind("unknown")).toBe(false);
  });

  it("idle → loading → success → close → idle", () => {
    let state = initialAdminModalState();
    state = adminModalReducer(state, { type: "OPEN", kind: "invite" });
    expect(state).toEqual({ kind: "invite", status: "idle", error: null });
    expect(isModalCloseLocked(state)).toBe(false);
    expect(canOpenAdminModal(state, "createRole")).toBe(true);

    state = adminModalReducer(state, { type: "LOADING" });
    expect(state.status).toBe("loading");
    expect(modalAriaBusy(state)).toBe(true);
    expect(isModalCloseLocked(state)).toBe(true);
    expect(canOpenAdminModal(state, "createRole")).toBe(false);

    state = adminModalReducer(state, { type: "SUCCESS" });
    expect(state).toEqual({ kind: "invite", status: "success", error: null });
    expect(isModalCloseLocked(state)).toBe(false);
    expect(modalFeedbackRole(state.status)).toBe("status");
    expect(modalAriaBusy(state)).toBe(false);

    state = adminModalReducer(state, { type: "CLOSE" });
    expect(state).toEqual(initialAdminModalState());
  });

  it("idle → loading → error → loading → success (error bisa di-retry)", () => {
    let state = adminModalReducer(initialAdminModalState(), { type: "OPEN", kind: "editPermissions" });
    state = adminModalReducer(state, { type: "LOADING" });
    state = adminModalReducer(state, { type: "ERROR", message: "Gagal menyimpan izin" });
    expect(state).toEqual({
      kind: "editPermissions",
      status: "error",
      error: "Gagal menyimpan izin"
    });
    expect(modalFeedbackRole(state.status)).toBe("alert");
    expect(isModalCloseLocked(state)).toBe(false);

    state = adminModalReducer(state, { type: "LOADING" });
    expect(state).toEqual({ kind: "editPermissions", status: "loading", error: null });
    state = adminModalReducer(state, { type: "SUCCESS" });
    expect(state.status).toBe("success");
    expect(state.error).toBeNull();
  });

  it("close terkunci saat loading (X / ESC / overlay / Batal diabaikan)", () => {
    const loading = adminModalReducer(
      adminModalReducer(initialAdminModalState(), { type: "OPEN", kind: "createRole" }),
      { type: "LOADING" }
    );
    expect(adminModalReducer(loading, { type: "CLOSE" })).toBe(loading);
    expect(adminModalReducer(loading, { type: "OPEN", kind: "invite" })).toBe(loading);
    expect(adminModalReducer(loading, { type: "SUCCESS" })).not.toBe(loading);
  });

  it("transisi invalid diabaikan (tidak ada success/error tanpa loading)", () => {
    const idle = adminModalReducer(initialAdminModalState(), { type: "OPEN", kind: "editUser" });
    expect(adminModalReducer(idle, { type: "SUCCESS" })).toBe(idle);
    expect(adminModalReducer(idle, { type: "ERROR", message: "x" })).toBe(idle);
    expect(modalFeedbackRole("idle")).toBeNull();
    expect(modalFeedbackRole("loading")).toBeNull();
  });
});

describe("DEV-0047 — wiring modal, a11y, dan memory-only", () => {
  it("semua aksi form memakai Dialog Radix dengan state & tombol Simpan/Batal", () => {
    for (const kind of ADMIN_MODAL_KINDS) {
      expect(admin, kind).toContain(`open={modal.kind === "${kind}"}`);
    }
    expect(admin.match(/<Dialog\b/g)?.length).toBe(5);
    expect(admin.match(/<DialogContent\b/g)?.length).toBe(5);
    expect((admin.match(/modal\.kind === "[a-zA-Z]+"\s*\? feedback\(/g) ?? []).length).toBe(5);
    expect((admin.match(/\{closeLocked \? "Menyimpan…" : "Simpan"\}/g) ?? []).length).toBe(5);
    expect((admin.match(/\{modal\.status === "success" \? "Selesai" : "Batal"\}/g) ?? []).length).toBe(5);
  });

  it("aria-busy, role=alert/status, fokus trap, dan close terkunci saat loading", () => {
    expect(admin).toContain('"aria-busy": modalAriaBusy(modal)');
    expect(admin).toContain("closeDisabled: closeLocked");
    expect(admin).toContain("onEscapeKeyDown: lockOutsideClose");
    expect(admin).toContain("onPointerDownOutside: lockOutsideClose");
    expect(admin).toContain("onInteractOutside: lockOutsideClose");
    expect(admin).toContain('role={feedbackRole}');
    expect(admin).toContain("feedbackRole === \"alert\" ? modal.error : successMessage");
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain("closeDisabled = false");
    expect(dialog).toContain("disabled={closeDisabled}");
    expect(dialog).toContain("@radix-ui/react-dialog");
    expect(dialog).toContain("<DialogPrimitive.Close");
  });

  it("setiap mutasi mendorong LOADING → SUCCESS/ERROR", () => {
    for (const name of ["inviteMutation", "resetMutation", "editMutation", "roleMutation", "assignMutation"]) {
      const start = admin.indexOf(`const ${name} = useMutation(`);
      expect(start, name).toBeGreaterThan(-1);
      const block = admin.slice(start, admin.indexOf("  });", start) + 5);
      expect(block, name).toContain('dispatch({ type: "LOADING" })');
      expect(block, name).toContain('dispatch({ type: "SUCCESS" })');
      expect(block, name).toContain('dispatch({ type: "ERROR", message: getApiErrorMessage(error) })');
    }
  });

  it("tanpa localStorage/sessionStorage; tautan aktivasi & reset hanya di memory", () => {
    expect(admin).not.toContain("localStorage");
    expect(admin).not.toContain("sessionStorage");
    expect(admin).toContain("useState<InviteUserResult | null>(null)");
    expect(admin).toContain("useState<ResetPasswordResult | null>(null)");
    expect(admin).toContain("Tautan aktivasi — tampil sekali");
    expect(admin).toContain("{inviteResult.activation.link}");
    expect(admin).toContain("{resetResult.reset.link}");
  });
});

describe("DEV-0047 — behavior existing & batas tidak berubah", () => {
  it("hospital select, role multi-select, dan permission checkbox dipertahankan", () => {
    expect(admin).toContain("listHospitals");
    expect(admin).toContain('id="invite-hospital"');
    expect(admin).toContain("hospitalItems.map((hospital)");
    expect(admin).toContain("roleItems");
    expect(admin).toContain("inviteRoles");
    expect(admin).toContain("permissionItems");
    expect(admin).toContain("newRolePermissions");
    expect(admin).toContain("assignedPermissions");
    expect(admin).toContain('type="checkbox"');
  });

  it("endpoint, query key, dan guard SSO tidak diubah", () => {
    for (const fn of [
      "listUsers",
      "listAdminRoles",
      "listPermissions",
      "listHospitals",
      "inviteUser",
      "resetUserPassword",
      "updateUser",
      "createAdminRole",
      "setAdminRolePermissions"
    ]) {
      expect(admin, fn).toContain(fn);
    }
    expect(admin).toContain("useAuthMe");
    expect(admin).not.toContain("fetchMe");
    expect(admin).not.toContain("queryKey: [\"auth-me\"]");
    expect(read("../src/router.tsx")).toContain("requireAdminSession(location)");
  });
});

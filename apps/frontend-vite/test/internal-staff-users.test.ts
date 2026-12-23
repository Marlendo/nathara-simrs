/**
 * SA-SIMRS-0028 / DEV-SIMRS-0048 — acceptance test FE staff tenant-scoped.
 * Runner: `bun test apps/frontend-vite/test/internal-staff-users.test.ts`
 *
 * Murni (tanpa DOM/fetch nyata/secret/PII): scan statis + reducer modal
 * existing (D9) + pemeriksaan berkas departments yang dihapus.
 */

import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import {
  ADMIN_TABS,
  adminModalReducer,
  initialAdminModalState,
  isAdminTab,
  isModalCloseLocked,
  modalFeedbackRole
} from "../src/lib/admin/users-roles-ui";
import { mapLegacyHospitalAdminPath } from "../src/lib/nav/legacy-redirects";
import { NAV_BY_ID } from "../src/lib/nav/registry";
import router from "../src/router";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

describe("SA-0028 — koreksi human: departments DIPERTAHANKAN utuh", () => {
  it("file, route, nav, legacy mapping, dan klien API departments tetap ada", () => {
    expect(existsSync(new URL("src/routes/dashboard-departments.tsx", root))).toBe(true);
    const fullPaths = Object.values(router.routesById).map((r) => r.fullPath);
    expect(fullPaths).toContain("/dashboard/departments");
    expect(NAV_BY_ID["departments"]).toBeDefined();
    expect(mapLegacyHospitalAdminPath("departments")).toBe("/dashboard/departments");

    expect(read("src/router.tsx")).toContain("DashboardDepartmentsPage");
    expect(read("src/lib/nav/registry.ts")).toContain('id: "departments"');
    expect(read("src/lib/nav/legacy-redirects.ts")).toContain('departments: "/dashboard/departments"');
    expect(read("src/lib/hospital-admin-api.ts")).toContain("listDepartments");
    expect(read("src/lib/hospital-admin-api.ts")).toContain("createDepartment");
    expect(read("src/lib/hospital-admin-api.ts")).toContain("updateDepartment");
  });
});

describe("SA-0028 / AT-FE-04 — staff baru = replika UI Pengguna & Peran internal", () => {
  const page = read("src/routes/dashboard-staff.tsx");
  const api = read("src/lib/internal-staff-api.ts");

  it("klien memakai fetch + CSRF ke endpoint internal saja", () => {
    expect(api).toContain("/v1/auth/internal/staff?limit=100&page=");
    expect(api).toContain('"/v1/auth/internal/staff/assignable-roles"');
    expect(api).toContain('"/v1/auth/internal/staff"');
    expect(api).toContain("`/v1/auth/internal/staff/${encodeURIComponent(id)}`");
    expect(api).toContain('"/v1/auth/internal/password/forgot"');
    expect(api).toContain("internalMutationHeaders");
    expect(api).toContain('credentials: "include"');
    expect(api).not.toContain('"/users"');
    expect(api).not.toContain('"/admin/users');
    expect(api).not.toContain('"/hospitals"');
    expect(api).not.toContain("localStorage");
    expect(api).not.toContain("sessionStorage");
  });

  it("halaman TIDAK memakai jalur SSO /users, select RS, atau storage token", () => {
    for (const banned of [
      '"/users"', '"/admin/users"', "listHospitals", "inviteUser(",
      "resetUserPassword(", "createAdminRole(", "setAdminRolePermissions(",
      "localStorage", "sessionStorage", "console.log"
    ]) {
      expect(page, banned).not.toContain(banned);
    }
    expect(page).toContain("/auth/internal/staff");
    expect(page).toContain("fetchInternalHospitalProfile");
    expect(page).toContain('id="invite-hospital"');
    expect(page).toContain('id="edit-user-hospital"');
    expect(page).toContain("disabled readOnly");
  });

  it("Tabs Pengguna | Peran, 3 modal berstate, dan tab Peran read-only", () => {
    expect(ADMIN_TABS).toEqual(["users", "roles"]);
    expect(isAdminTab("users")).toBe(true);
    expect(isAdminTab("roles")).toBe(true);
    expect(page).toContain('from "@/components/ui/tabs"');
    expect(page).toContain('<TabsTrigger value="users">Pengguna</TabsTrigger>');
    expect(page).toContain('<TabsTrigger value="roles">Peran</TabsTrigger>');
    expect(page).toContain('value={activeTab}');
    expect(page).toContain("isAdminTab(value)");
    expect(page).toContain("useReducer(adminModalReducer, undefined, initialAdminModalState)");
    expect(page.match(/<Dialog\b/g)?.length).toBe(3);
    for (const kind of ["invite", "editUser", "resetPassword"]) {
      expect(page, kind).toContain(`open={modal.kind === "${kind}"}`);
    }
    expect(page).toContain('"aria-busy": modalAriaBusy(modal)');
    expect(page).toContain("onEscapeKeyDown: lockOutsideClose");
    expect(page).toContain("onPointerDownOutside: lockOutsideClose");
    expect(page).toContain("onInteractOutside: lockOutsideClose");
    expect(page).toContain('role={feedbackRole}');
    for (const name of ["inviteMutation", "resetMutation", "editMutation"]) {
      const start = page.indexOf(`const ${name} = useMutation(`);
      expect(start, name).toBeGreaterThan(-1);
      const block = page.slice(start, page.indexOf("  });", start) + 5);
      expect(block, name).toContain('dispatch({ type: "LOADING" })');
      expect(block, name).toContain('dispatch({ type: "SUCCESS" })');
      expect(block, name).toContain('dispatch({ type: "ERROR", message: getApiErrorMessage(error) })');
    }
    const rolesTab = page.slice(page.indexOf('<TabsContent value="roles"'));
    expect(rolesTab).not.toContain("Tambah peran");
    expect(rolesTab).not.toContain("Ubah izin peran");
    expect(rolesTab).not.toContain("permission");
  });
});

describe("SA-0028 / AT-FE-06 — reducer modal berstate (D9, tanpa perubahan)", () => {
  it("idle → loading → success/error → close; close terkunci saat loading", () => {
    let state = initialAdminModalState();
    state = adminModalReducer(state, { type: "OPEN", kind: "invite" });
    expect(state).toEqual({ kind: "invite", status: "idle", error: null });
    expect(isModalCloseLocked(state)).toBe(false);
    state = adminModalReducer(state, { type: "LOADING" });
    expect(isModalCloseLocked(state)).toBe(true);
    expect(modalFeedbackRole(state.status)).toBeNull();
    expect(adminModalReducer(state, { type: "CLOSE" })).toBe(state);
    state = adminModalReducer(state, { type: "ERROR", message: "Ditolak" });
    expect(modalFeedbackRole(state.status)).toBe("alert");
    state = adminModalReducer(state, { type: "LOADING" });
    state = adminModalReducer(state, { type: "SUCCESS" });
    expect(modalFeedbackRole(state.status)).toBe("status");
    state = adminModalReducer(state, { type: "CLOSE" });
    expect(state).toEqual(initialAdminModalState());
  });
});

// ─────────────────────── SA-0030: AT-FE-R1..R4 ───────────────────────

describe("SA-0030 — modal Ubah Pengguna: SATU peran (AT-FE-R1..R4)", () => {
  const page = read("src/routes/dashboard-staff.tsx");
  const api = read("src/lib/internal-staff-api.ts");
  const editStart = page.indexOf("{/* Modal: Ubah Pengguna */}");
  const editModal = page.slice(editStart, page.indexOf("{/* Modal: Reset password", editStart));

  it("AT-FE-R1: klien API kirim roleKey?: string ke endpoint internal yang sama", () => {
    expect(api).toContain("roleKey?: string");
    expect(api).toContain("`/v1/auth/internal/staff/${encodeURIComponent(id)}`");
    expect(api).toContain('method: "PUT"');
    expect(api).toContain("internalMutationHeaders");
    expect(api).not.toContain('"/users"');
    expect(api).not.toContain('"/admin/users');
    expect(api).not.toContain("localStorage");
    expect(api).not.toContain("sessionStorage");
  });

  it("AT-FE-R2: modal edit = Select tunggal + peran sekarang + kirim roleKey + Simpan disable", () => {
    expect(page).toContain("roles: string[]");
    expect(page).toContain("roleKey: string");
    expect(page).toContain("roleKey: value.roleKey");
    expect(editModal).toContain("Peran sekarang");
    expect(editModal).toContain("Peran (pilih satu)");
    expect(editModal).toContain('id="edit-user-role"');
    expect(editModal).toContain("<Select");
    expect(editModal).toContain("editingUser?.roleKey === \"\"");
    expect(editModal).not.toContain("<ToggleList");
    expect(editModal).not.toContain("roleKeys");
  });

  it("AT-FE-R3: tanpa modal/tab baru; 3 <Dialog>; tab Peran tetap read-only", () => {
    expect(page.match(/<Dialog\b/g)?.length).toBe(3);
    expect(page).toContain("useReducer(adminModalReducer, undefined, initialAdminModalState)");
    expect(page).toContain('<TabsTrigger value="users">Pengguna</TabsTrigger>');
    expect(page).toContain('<TabsTrigger value="roles">Peran</TabsTrigger>');
    const rolesTab = page.slice(page.indexOf('<TabsContent value="roles"'));
    expect(rolesTab).not.toContain("Tambah peran");
    expect(rolesTab).not.toContain("Ubah izin peran");
    expect(rolesTab).not.toContain("permission");
  });

  it("AT-FE-R4: reducer existing tetap hijau tanpa perubahan", () => {
    let state = adminModalReducer(initialAdminModalState(), { type: "OPEN", kind: "editUser" });
    expect(state).toEqual({ kind: "editUser", status: "idle", error: null });
    state = adminModalReducer(state, { type: "LOADING" });
    expect(isModalCloseLocked(state)).toBe(true);
    state = adminModalReducer(state, { type: "SUCCESS" });
    expect(modalFeedbackRole(state.status)).toBe("status");
    expect(ADMIN_TABS).toEqual(["users", "roles"]);
    expect(isAdminTab("roles")).toBe(true);
  });
});

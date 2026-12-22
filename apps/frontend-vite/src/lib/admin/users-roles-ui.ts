/**
 * @file users-roles-ui.ts
 * @path apps/frontend-vite/src/lib/admin/users-roles-ui.ts
 * @description State murni untuk tab Pengguna/Peran & modal aksi di halaman
 *   "Pengguna & Peran" (/admin, /system-admin/users). Tidak menyimpan token,
 *   kredensial, atau tautan sekali tampil di storage apapun — seluruh state
 *   hanya berada di memory komponen.
 * @see plan/dev_simrs_0047_users_roles_tabs_modal.md
 */

export const ADMIN_TABS = ["users", "roles"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export const ADMIN_MODAL_KINDS = [
  "invite",
  "createRole",
  "editPermissions",
  "editUser",
  "resetPassword"
] as const;
export type AdminModalKind = (typeof ADMIN_MODAL_KINDS)[number];

export const ADMIN_MODAL_STATUSES = ["idle", "loading", "success", "error"] as const;
export type AdminModalStatus = (typeof ADMIN_MODAL_STATUSES)[number];

export type AdminModalState = {
  kind: AdminModalKind | null;
  status: AdminModalStatus;
  /** Pesan error dari BE untuk role="alert"; null pada status lain. */
  error: string | null;
};

export type AdminModalAction =
  | { type: "OPEN"; kind: AdminModalKind }
  | { type: "CLOSE" }
  | { type: "LOADING" }
  | { type: "SUCCESS" }
  | { type: "ERROR"; message: string };

export function isAdminTab(value: string): value is AdminTab {
  return (ADMIN_TABS as readonly string[]).includes(value);
}

export function isAdminModalKind(value: string): value is AdminModalKind {
  return (ADMIN_MODAL_KINDS as readonly string[]).includes(value);
}

export function initialAdminModalState(): AdminModalState {
  return { kind: null, status: "idle", error: null };
}

/** Close (X / ESC / overlay / tombol Batal) dikunci hanya saat mutasi berjalan. */
export function isModalCloseLocked(state: AdminModalState): boolean {
  return state.status === "loading";
}

export function canOpenAdminModal(state: AdminModalState, kind: AdminModalKind): boolean {
  return state.status !== "loading" && state.kind !== kind;
}

export function modalAriaBusy(state: AdminModalState): boolean {
  return state.status === "loading";
}

/** role="alert" untuk error, role="status" untuk success, tanpa peran saat idle/loading. */
export function modalFeedbackRole(status: AdminModalStatus): "alert" | "status" | null {
  if (status === "error") return "alert";
  if (status === "success") return "status";
  return null;
}

export function adminModalReducer(
  state: AdminModalState,
  action: AdminModalAction
): AdminModalState {
  switch (action.type) {
    case "OPEN":
      if (isModalCloseLocked(state)) return state;
      return { kind: action.kind, status: "idle", error: null };
    case "CLOSE":
      if (isModalCloseLocked(state)) return state;
      return initialAdminModalState();
    case "LOADING":
      if (!state.kind || state.status === "loading") return state;
      return { ...state, status: "loading", error: null };
    case "SUCCESS":
      if (state.status !== "loading") return state;
      return { ...state, status: "success", error: null };
    case "ERROR":
      if (state.status !== "loading") return state;
      return { ...state, status: "error", error: action.message };
    default:
      return state;
  }
}

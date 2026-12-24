/**
 * @file profile-password-modal.ts — [DEV-SIMRS-0058] state murni modal
 *   "Ganti Password Internal" di `/dashboard/profile`.
 * @path apps/frontend-vite/src/lib/profile-password-modal.ts
 * @description Transisi eksplisit idle → loading → success|error, kunci close
 *   saat loading, serta sanitasi pesan error server/policy. Kredensial TIDAK
 *   pernah masuk state ini maupun storage apapun (hanya memory komponen).
 * @see plan/dev_simrs_0058_password_modal.md
 */

export const PASSWORD_MODAL_STATUSES = ["idle", "loading", "success", "error"] as const;
export type PasswordModalStatus = (typeof PASSWORD_MODAL_STATUSES)[number];

export type PasswordModalState = {
  open: boolean;
  status: PasswordModalStatus;
  /** Pesan policy/error aman untuk role="alert"; null pada status lain. */
  error: string | null;
};

export type PasswordModalAction =
  | { type: "OPEN" }
  | { type: "CLOSE" }
  | { type: "LOADING" }
  | { type: "SUCCESS" }
  | { type: "ERROR"; message: string };

export const PASSWORD_MODAL_SUCCESS_MESSAGE =
  "Password berhasil diubah. Semua sesi lain telah dicabut.";

const PASSWORD_MODAL_FALLBACK_ERROR =
  "Gagal mengubah password. Periksa kembali dan coba lagi.";

/** Pola detail internal/teknis yang TIDAK boleh tampil di UI. */
const INTERNAL_DETAIL_PATTERN =
  /\b(P\d{4}|prisma|stack\s*trace|passwordHash|refreshToken|SELECT\s|INSERT\s|UPDATE\s|DELETE\s|ECONN|ETIMEDOUT|EAI_AGAIN|Internal server error|localhost)\b|\/v1\/|\/home\/|file:\/\/|https?:\/\/|[\r\n]|<[^>]+>/i;

/**
 * Hanya pesan server/policy ringkas yang ditampilkan inline. Segala detail
 * internal (path, stack, SQL, kode Prisma, URL, karakter kontrol) diganti
 * pesan generik agar tidak membocorkan informasi sistem.
 */
export function sanitizePasswordErrorMessage(raw: unknown): string {
  if (typeof raw !== "string") return PASSWORD_MODAL_FALLBACK_ERROR;
  const message = raw.trim();
  if (!message || message.length > 160 || INTERNAL_DETAIL_PATTERN.test(message)) {
    return PASSWORD_MODAL_FALLBACK_ERROR;
  }
  return message;
}

export function initialPasswordModalState(): PasswordModalState {
  return { open: false, status: "idle", error: null };
}

/** Close (X / ESC / overlay / klik luar / Batal) dikunci hanya saat loading. */
export function isPasswordModalCloseLocked(state: PasswordModalState): boolean {
  return state.status === "loading";
}

export function passwordModalAriaBusy(state: PasswordModalState): boolean {
  return state.status === "loading";
}

/** role="alert" untuk error, role="status" untuk sukses, null saat idle/loading. */
export function passwordModalFeedbackRole(status: PasswordModalStatus): "alert" | "status" | null {
  if (status === "error") return "alert";
  if (status === "success") return "status";
  return null;
}

export function passwordModalReducer(
  state: PasswordModalState,
  action: PasswordModalAction
): PasswordModalState {
  switch (action.type) {
    case "OPEN":
      if (isPasswordModalCloseLocked(state)) return state;
      return { open: true, status: "idle", error: null };
    case "CLOSE":
      if (isPasswordModalCloseLocked(state)) return state;
      return initialPasswordModalState();
    case "LOADING":
      if (!state.open || state.status === "loading") return state;
      return { ...state, status: "loading", error: null };
    case "SUCCESS":
      if (state.status !== "loading") return state;
      return { ...state, status: "success", error: null };
    case "ERROR":
      if (state.status !== "loading") return state;
      return { ...state, status: "error", error: sanitizePasswordErrorMessage(action.message) };
    default:
      return state;
  }
}

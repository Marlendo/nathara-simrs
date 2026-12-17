/**
 * @file internal-auth.errors.ts
 * @path apps/backend/src/modules/auth/internal-auth.errors.ts
 * @description [F1 internal auth] Pemetaan error kode stabil (kontrak §6.2).
 *   Pesan generik anti-enumerasi; `code` dibaca GlobalExceptionFilter dari payload
 *   HttpException. TIDAK ada stack/Prisma error yang dikirim ke klien.
 * @see plan/sa_simrs_0020_f1_contract.md §6.2
 */

import { HttpException } from "@nestjs/common";

export type InternalAuthCode =
  | "csrf-invalid"
  | "validation-failed"
  | "unauthenticated"
  | "session-expired"
  | "session-revoked"
  | "invalid-credentials"
  | "account-locked"
  | "account-disabled"
  | "sso-account"
  | "sso-account-conflict"
  | "role-reserved"
  | "tenant-missing"
  | "insufficient-permissions"
  | "csrf-origin"
  | "too-many-attempts"
  // [F2] Kode aditif untuk pintu internal (bukan namespace SSO).
  | "invalid-current-password"
  | "password-policy-violation"
  // [F4] Token aktivasi/reset sekali pakai.
  | "token-invalid"
  | "token-expired"
  // [SA-SIMRS-0024] Pembatasan undangan SYSTEM_ADMIN + toggle peran RS.
  | "hospital-required"
  | "role-required"
  | "role-not-assignable"
  | "role-not-found"
  | "role-pinned"
  | "role-in-use";

export type InternalAuthException = HttpException & { retryAfterSeconds?: number };

export function internalAuthError(status: number, code: InternalAuthCode, message: string): InternalAuthException {
  return new HttpException({ code, message }, status) as InternalAuthException;
}

export const authError = {
  unauthenticated: () => internalAuthError(401, "unauthenticated", "Silakan masuk"),
  sessionExpired: () => internalAuthError(401, "session-expired", "Sesi berakhir — silakan masuk ulang"),
  sessionRevoked: () => internalAuthError(401, "session-revoked", "Sesi tidak berlaku lagi"),
  accountLocked: (retryAfterSeconds?: number) => {
    const e = internalAuthError(403, "account-locked", "Akun terkunci sementara");
    if (retryAfterSeconds && retryAfterSeconds > 0) e.retryAfterSeconds = Math.ceil(retryAfterSeconds);
    return e;
  },
  accountDisabled: () => internalAuthError(403, "account-disabled", "Akun tidak aktif — hubungi admin"),
  ssoAccount: () => internalAuthError(403, "sso-account", "Akun ini masuk lewat SSO"),
  ssoAccountConflict: () =>
    internalAuthError(403, "sso-account-conflict", "Akun tidak dapat dihubungkan dengan SSO — hubungi admin"),
  roleReserved: () => internalAuthError(403, "role-reserved", "Akses ditolak — hubungi admin SIMRS"),
  tenantMissing: () => internalAuthError(403, "tenant-missing", "Akun belum terhubung ke rumah sakit"),
  insufficientPermissions: () => internalAuthError(403, "insufficient-permissions", "Anda tidak memiliki akses"),
  csrfInvalid: () => internalAuthError(400, "csrf-invalid", "Permintaan tidak valid"),
  csrfOrigin: () => internalAuthError(403, "csrf-origin", "Permintaan tidak valid"),
  // [F2] Respons login SELALU generik untuk email tidak ada / password salah.
  invalidCredentials: () => internalAuthError(401, "invalid-credentials", "Email atau password salah"),
  tooManyAttempts: (retryAfterSeconds?: number) => {
    const e = internalAuthError(429, "too-many-attempts", "Terlalu banyak percobaan");
    if (retryAfterSeconds && retryAfterSeconds > 0) e.retryAfterSeconds = Math.ceil(retryAfterSeconds);
    return e;
  },
  validationFailed: (message = "Permintaan tidak valid") =>
    internalAuthError(400, "validation-failed", message),
  invalidCurrentPassword: () =>
    internalAuthError(403, "invalid-current-password", "Password saat ini tidak valid"),
  passwordPolicyViolation: (reason: string) =>
    internalAuthError(400, "password-policy-violation", `Kebijakan password tidak terpenuhi: ${reason}`),
  // [F4] Pesan generik: tidak membedakan token tidak ada / sudah dipakai / salah akun.
  tokenInvalid: () => internalAuthError(400, "token-invalid", "Tautan tidak valid atau sudah digunakan"),
  tokenExpired: () => internalAuthError(400, "token-expired", "Tautan sudah kedaluwarsa — minta tautan baru"),
  // [SA-SIMRS-0024] Error stabil — TIDAK ada silent default ke RS pertama.
  // [DEV-0039] Pesan bisa diperketat untuk jalur ADMIN_SSO (tanpa mengubah code/status).
  hospitalRequired: (message = "Rumah sakit wajib dipilih") =>
    internalAuthError(400, "hospital-required", message),
  roleRequired: () => internalAuthError(400, "role-required", "Peran wajib dipilih"),
  roleNotAssignable: () =>
    internalAuthError(403, "role-not-assignable", "Hanya peran Admin Rumah Sakit yang dapat ditetapkan"),
  roleNotFound: () => internalAuthError(404, "role-not-found", "Peran tidak tersedia di rumah sakit ini"),
  rolePinned: () => internalAuthError(400, "role-pinned", "Peran Admin Rumah Sakit tidak dapat dinonaktifkan"),
  roleInUse: (count: number) =>
    internalAuthError(409, "role-in-use", `Peran masih digunakan oleh ${count} akun di rumah sakit ini`)
};

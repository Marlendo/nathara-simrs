/**
 * @file internal-auth-errors.ts — [F3] Pemetaan error login internal (PURE, tanpa import).
 * @path apps/frontend-vite/src/lib/internal-auth-errors.ts
 * @description Kode stabil kontrak §6.2 → pesan inline generik anti-enumerasi.
 *   TIDAK membedakan email tidak ada vs password salah. Tidak ada token/secret.
 *   Dipisah dari klien fetch agar bisa di-unit-test dengan `bun test` tanpa DOM.
 * @see plan/sa_simrs_0019_internal_auth.md §2.1 · plan/sa_simrs_0020_f1_contract.md §6.2
 */

export type InternalLoginError = {
  /** Kode stabil dari BE (fallback `network-error` / `unknown-error`). */
  code: string;
  /** Pesan aman untuk ditampilkan inline. */
  message: string;
  /** Sisa waktu dari header Retry-After (detik), bila ada. */
  retryAfterSeconds: number | null;
};

/** Copy generik. `password-change-required` bersifat defensible: F5/F6 belum aktif. */
const MESSAGE_BY_CODE: Record<string, string> = {
  "invalid-credentials": "Email atau password salah.",
  "account-locked": "Akun terkunci sementara.",
  "account-disabled": "Akun tidak aktif — hubungi admin SIMRS.",
  "too-many-attempts": "Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.",
  "password-change-required": "Password harus diubah sebelum masuk — hubungi admin SIMRS.",
  "validation-failed": "Periksa kembali email dan password Anda.",
  "csrf-invalid": "Permintaan tidak valid — muat ulang halaman lalu coba lagi.",
  "csrf-origin": "Permintaan tidak valid — muat ulang halaman lalu coba lagi.",
  "sso-account": "Akun ini masuk lewat SSO — gunakan tombol Masuk dengan SSO.",
  "sso-account-conflict": "Akun tidak dapat dihubungkan dengan SSO — hubungi admin SIMRS.",
  "tenant-missing": "Akun belum terhubung ke rumah sakit — hubungi admin SIMRS.",
  "insufficient-permissions": "Anda tidak memiliki akses — hubungi admin SIMRS.",
  "network-error": "Jaringan tidak tersedia — coba lagi beberapa saat."
};

function parseRetry(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.ceil(value);
}

/**
 * Map payload `{ success:false, error:{ code, message } }` + status + header
 * menjadi pesan inline. `message` mentah BE TIDAK dipakai kecuali kode tak dikenal
 * DAN status 400 validation (tetap dibatasi panjangnya).
 */
export function mapInternalLoginError(input: {
  status: number;
  code?: string | null;
  message?: string | null;
  retryAfter?: string | null;
  retryAfterSeconds?: number | null;
}): InternalLoginError {
  const code = typeof input.code === "string" && input.code.trim() ? input.code.trim() : "";
  const retryAfterSeconds = parseRetry(input.retryAfter ?? input.retryAfterSeconds);

  if (input.status === 0) {
    return { code: "network-error", message: MESSAGE_BY_CODE["network-error"]!, retryAfterSeconds: null };
  }

  const known = code ? MESSAGE_BY_CODE[code] : undefined;
  if (known) return { code, message: known, retryAfterSeconds };

  // Fallback TIDAK menampilkan stack/Prisma; pesan BE dibatasi & hanya untuk 400.
  const raw = typeof input.message === "string" ? input.message.trim().slice(0, 160) : "";
  const message =
    input.status === 400 && raw
      ? raw
      : "Masuk gagal — coba lagi atau hubungi admin SIMRS.";
  return { code: code || "unknown-error", message, retryAfterSeconds };
}

/** Format sisa waktu untuk `account-locked` / `too-many-attempts`. */
export function formatRetrySeconds(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds < 60) return `${seconds} detik`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} menit ${rest} detik` : `${minutes} menit`;
}

/**
 * Kode yang mem-blok submit sementara (cooldown). `account-locked` juga blok
 * sampai lockout berakhir; tanpa Retry-After tetap ditampilkan (tanpa angka).
 */
export function isCooldownCode(code: string): boolean {
  return code === "too-many-attempts" || code === "account-locked";
}

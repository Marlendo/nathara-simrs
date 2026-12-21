/**
 * @file login-throttle.util.ts
 * @path apps/backend/src/common/http/login-throttle.util.ts
 * @description SA-SIMRS-0025: ruang lingkup bucket `login` (5/menit).
 *   Bucket kredensial HANYA berlaku untuk route yang memproses kredensial/token;
 *   endpoint data & administrasi tidak boleh menghabiskannya (penyebab 429 storm
 *   di /admin). Fungsi murni — tanpa IO/secret — agar bisa diuji langsung.
 *   Limit/TTL bucket TIDAK diubah; hanya `skipIf` yang membatasi pemakaiannya.
 */
import type { ExecutionContext } from "@nestjs/common";

/**
 * Path kredensial kanonis (sudah termasuk prefix versioning `/v1`).
 * Daftar ini = pengecualian dari `skipIf` default-true bucket `login`.
 * `@Throttle({ login: ... })` pada route-route ini TETAP berlaku (5/10/20).
 */
export const LOGIN_THROTTLE_PATHS = new Set([
  // SSO: pertukaran kredensial IdP / Bearer access_token.
  "/v1/auth/sso/login",
  "/v1/auth/sso/exchange",
  // Pintu internal: login + aktivasi + forgot/reset/change + refresh token.
  "/v1/auth/internal/login",
  "/v1/auth/internal/activate",
  "/v1/auth/internal/password/forgot",
  "/v1/auth/internal/password/reset",
  "/v1/auth/internal/password/change",
  "/v1/auth/internal/refresh"
]);

/** Normalisasi path: buang query/fragment dan trailing slash. */
export function normalizeThrottlePath(raw: string | undefined): string {
  const path = String(raw ?? "").split(/[?#]/)[0] ?? "";
  if (path.length > 1) return path.replace(/\/+$/, "");
  return path || "/";
}

/** true = path termasuk kredensial → bucket `login` JANGAN di-skip. */
export function isCredentialThrottlePath(raw: string | undefined): boolean {
  return LOGIN_THROTTLE_PATHS.has(normalizeThrottlePath(raw));
}

/**
 * `skipIf` untuk throttler bernama `login`: skip oleh default, terkecuali
 * route kredensial di atas. Bucket `short` (10/detik) dan `long` (100/menit)
 * TIDAK memakai callback ini → proteksi burst/traffic normal tetap utuh.
 */
export function loginThrottleSkipIf(context: ExecutionContext): boolean {
  const req = context.switchToHttp().getRequest<{ originalUrl?: string; path?: string }>();
  const raw = req?.originalUrl ?? req?.path ?? "";
  return !isCredentialThrottlePath(raw);
}

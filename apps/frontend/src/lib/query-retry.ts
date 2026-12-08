/**
 * @file query-retry.ts
 * @path apps/frontend/src/lib/query-retry.ts
 * @description Kebijakan retry query FE: jangan perburuk throttling backend (429).
 * @see Bug 2026-12-08 — "Cari tagihan" memicu 4x GET /v1/billing → ThrottlerException.
 *
 * TIDAK menyentuh konfigurasi backend/throttler. Ini murni pembatasan sisi klien.
 */

import axios from "axios";

/** Pesan jujur untuk HTTP 429 (bukan "Terjadi kesalahan" generik). */
export const RATE_LIMIT_MESSAGE = "Terlalu banyak permintaan, tunggu sebentar.";

/** Detail di bawah judul 429 — arahkan pengguna ke tombol Coba lagi. */
export const RATE_LIMIT_HINT =
  "Permintaan dibatasi sistem. Tunggu sebentar lalu gunakan tombol Coba lagi.";

/** Deteksi 429 dari Axios (NestJS ThrottlerException → status 429). */
export function isRateLimitError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 429;
}

/**
 * Retries terbatas. 429 TIDAK di-retry (retry justru menambah tekanan ke throttler);
 * error lain hanya 1 retry, dengan backoff dari `queryRetryDelay`.
 *
 * Default React Query v5 adalah 3 retry → 4 request untuk satu key. Itu penyebab
 * "GET /v1/billing diulang 4x" saat query key berubah tiap ketikan.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (isRateLimitError(error)) return false;
  return failureCount < 1;
}

/** Backoff eksponensial ringan: 1s, 2s, 4s (maks 5s). */
export function queryRetryDelay(retryAttempt: number): number {
  return Math.min(1000 * 2 ** retryAttempt, 5000);
}

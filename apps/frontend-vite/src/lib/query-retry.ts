/**
 * @file query-retry.ts
 * @path apps/frontend-vite/src/lib/query-retry.ts
 * @description Kebijakan retry query FE: jangan perburuk throttling backend (429).
 * @see Bug 2026-12-08 — "Cari tagihan" memicu 4x GET /v1/billing → ThrottlerException.
 * @see SA-SIMRS-0025 — retry 401/429 di /admin membuat 429 storm berkelanjutan.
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

/** Status HTTP dari error Axios, atau null untuk error non-HTTP. */
export function responseStatus(error: unknown): number | null {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return typeof status === "number" ? status : null;
}

/**
 * Retries terbatas. SEMUA 4xx TIDAK di-retry — khususnya 401/403 (sesi/izin,
 * retry tidak akan mengubah hasil) dan 429 (retry menambah tekanan throttler).
 * Error non-4xx (mis. 500/503) hanya 1 retry dengan backoff `queryRetryDelay`.
 *
 * Default React Query v5 adalah 3 retry → 4 request untuk satu key; itu
 * penyebab "GET /v1/billing diulang 4x" dan 429 storm di /admin.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = responseStatus(error);
  if (status !== null && status >= 400 && status < 500) return false;
  return failureCount < 1;
}

/** Baca header `Retry-After` (detik atau HTTP-date) → ms; null bila tidak ada. */
export function parseRetryAfter(raw: string | null | undefined, now = Date.now()): number | null {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - now);
  return null;
}

/** Ambil `Retry-After` dari response Axios (header mungkin array). */
export function retryAfterMs(error: unknown, now = Date.now()): number | null {
  if (!axios.isAxiosError(error)) return null;
  const header = error.response?.headers?.["retry-after"];
  const raw = Array.isArray(header) ? header[0] : header;
  return parseRetryAfter(raw, now);
}

/**
 * Backoff eksponensial ringan (1s, 2s, maks 5s). Bila server mengirim
 * `Retry-After`, pakai nilai itu (dibatasi 60s) agar klien tidak membanjiri
 * server saat cooldown. Dipakai RQ v5 sebagai `retryDelay(attempt, error)`.
 */
export function queryRetryDelay(retryAttempt: number, error?: unknown): number {
  const serverDelay = error ? retryAfterMs(error) : null;
  if (serverDelay !== null) return Math.min(Math.max(serverDelay, 0), 60_000);
  return Math.min(1000 * 2 ** retryAttempt, 5000);
}

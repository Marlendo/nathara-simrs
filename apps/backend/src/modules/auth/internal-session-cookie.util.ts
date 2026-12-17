/**
 * @file internal-session-cookie.util.ts
 * @path apps/backend/src/modules/auth/internal-session-cookie.util.ts
 * @description [F1 internal auth] Nama/flags cookie pintu internal + util token opaque.
 *   simrs_staff: opaque 32 byte (base64url), HttpOnly/Strict/Secure, server HANYA
 *   menyimpan SHA-256 hex. simrs_csrf: double-submit, SENGAJA TANPA HttpOnly.
 *   NOL dependency baru (node:crypto). NAMA cookie = konstanta code, bukan env.
 * @see plan/sa_simrs_0020_f1_contract.md §3
 */

import { createHash, randomBytes } from "node:crypto";

export const INTERNAL_STAFF_COOKIE = "simrs_staff";
/** Fase-2 (D4) — dideklarasikan, TIDAK diterbitkan di F1. */
export const INTERNAL_PATIENT_COOKIE = "simrs_patient";
export const INTERNAL_CSRF_COOKIE = "simrs_csrf";

const OPAQUE_BYTES = 32;

export type CookieResponse = {
  append?: (key: string, value: string) => void;
  setHeader?: (key: string, value: string) => void;
};

/** Baca cookie dari header mentah — tanpa cookie-parser (pola supabase-sso.guard.ts). */
export function readCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** CSPRNG 32 byte → base64url. Nilai mentah HANYA di cookie. */
export function newOpaqueToken(): string {
  return randomBytes(OPAQUE_BYTES).toString("base64url");
}

/** SHA-256 hex token opaque — yang disimpan di UserSession.refreshToken. */
export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function secureFlag(): string {
  const secure = (process.env.APP_URL ?? "").startsWith("https://") || process.env.NODE_ENV === "production";
  return secure ? "; Secure" : "";
}

/** HttpOnly + SameSite=Strict — tidak pernah dibaca JS. */
function staffFlags(maxAgeS: number): string {
  return `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${secureFlag()}`;
}

/** Sengaja TIDAK HttpOnly: FE baca untuk header X-CSRF-Token. */
function csrfFlags(maxAgeS: number): string {
  return `Path=/; SameSite=Strict; Max-Age=${maxAgeS}${secureFlag()}`;
}

export function internalStaffCookieHeader(value: string, maxAgeS: number): string {
  return `${INTERNAL_STAFF_COOKIE}=${encodeURIComponent(value)}; ${staffFlags(Math.max(0, Math.floor(maxAgeS)))}`;
}

export function internalCsrfCookieHeader(value: string, maxAgeS: number): string {
  return `${INTERNAL_CSRF_COOKIE}=${encodeURIComponent(value)}; ${csrfFlags(Math.max(0, Math.floor(maxAgeS)))}`;
}

/** S7: hapus dengan flag IDENTIK dengan penerbitan (Path/Secure). */
export function clearInternalStaffCookieHeader(): string {
  return `${INTERNAL_STAFF_COOKIE}=; ${staffFlags(0)}`;
}

export function clearInternalCsrfCookieHeader(): string {
  return `${INTERNAL_CSRF_COOKIE}=; ${csrfFlags(0)}`;
}

export function applyInternalCookieHeaders(res: CookieResponse, headers: string[]): void {
  for (const header of headers) {
    if (typeof res.append === "function") res.append("Set-Cookie", header);
    else if (typeof res.setHeader === "function") res.setHeader("Set-Cookie", header);
  }
}

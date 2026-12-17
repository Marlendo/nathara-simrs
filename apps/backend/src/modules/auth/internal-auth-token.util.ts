/**
 * @file internal-auth-token.util.ts
 * @path apps/backend/src/modules/auth/internal-auth-token.util.ts
 * @description [F4] Util murni token aktivasi/reset akun internal.
 *   Token >=32 byte CSPRNG (reuse `newOpaqueToken`), DB menyimpan SHA-256 hex,
 *   TTL 24 jam, sekali pakai. TIDAK ada password default dan TIDAK ada nilai
 *   token/secret yang dicetak ke log.
 * @see plan/sa_simrs_0020_f1_contract.md §6.3, plan/sa_simrs_0019_internal_auth.md §3.4
 */

import { authError } from "./internal-auth.errors";
import { hashOpaqueToken, newOpaqueToken } from "./internal-session-cookie.util";

export const AUTH_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const AUTH_TOKEN_KINDS = ["ACTIVATION", "RESET"] as const;
export type AuthTokenKind = (typeof AUTH_TOKEN_KINDS)[number];

export type IssuedAuthToken = {
  /** Token mentah — tampil SATU kali ke admin, TIDAK pernah disimpan/log. */
  token: string;
  tokenHash: string;
  link: string;
  expiresAt: Date;
};

function trimBase(value: string): string {
  return (value || "https://simrs.nathara.ac.id").trim().replace(/\/+$/, "");
}

/** Tautan FE publik; token hanya di query string, bukan di path/log server. */
export function authTokenLink(appUrl: string, kind: AuthTokenKind, token: string): string {
  const path = kind === "ACTIVATION" ? "activate" : "reset-password";
  return `${trimBase(appUrl)}/${path}?token=${encodeURIComponent(token)}`;
}

export function issueAuthToken(appUrl: string, kind: AuthTokenKind, now: Date = new Date()): IssuedAuthToken {
  const token = newOpaqueToken();
  return {
    token,
    tokenHash: hashOpaqueToken(token),
    link: authTokenLink(appUrl, kind, token),
    expiresAt: new Date(now.getTime() + AUTH_TOKEN_TTL_MS)
  };
}

export type StoredAuthToken = {
  id: string;
  userId: string;
  kind: string;
  expiresAt: Date;
  usedAt: Date | null;
};

/** Fail-closed: salah jenis / sudah dipakai / lewat expiry → error stabil generik. */
export function assertAuthTokenUsable(
  row: StoredAuthToken | null,
  allowed: readonly AuthTokenKind[],
  now: Date = new Date()
): asserts row is StoredAuthToken {
  if (!row || !allowed.includes(row.kind as AuthTokenKind)) throw authError.tokenInvalid();
  if (row.usedAt) throw authError.tokenInvalid();
  if (row.expiresAt.getTime() <= now.getTime()) throw authError.tokenExpired();
}

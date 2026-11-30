/**
 * @file sso-session-cookie.util.ts
 * @path apps/backend/src/modules/auth/sso-session-cookie.util.ts
 * @description Sesi app signed server-validated (tutup H2, OPSI A SA0002 §4.1):
 * cookie `simrs_sso = v1.<body>.<sig>` dengan HMAC-SHA256 (node:crypto built-in,
 * NOL dependency baru). body = { sub, uid, role, scope, iat, exp } (12 jam, sliding
 * via login ulang); guard BE verifikasi signature + expiry + exact admin/SIMRS,
 * lalu attach req.user. Bearer tetap didukung. Cookie mentah lama (user-id
 * tanpa prefix `v1.`) DITOLAK. Secret sesi (`SSO_SESSION_SECRET`) dari file VPS
 * via env — NOL nilai di code/log; hilang/lemah = fail-closed.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";

export const SSO_COOKIE_NAME = "simrs_sso";
export const SSO_SESSION_TTL_S = 12 * 60 * 60; // 12 jam (Max-Age=43200, dipertahankan)
const MIN_SECRET_LEN = 32;

export type SsoSessionBody = {
  sub: string;
  uid: string;
  role: string;
  scope: string;
  iat: number;
  exp: number;
};

function b64urlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

/** Ambil secret sesi dari env — fail-closed bila hilang/lemah (NOL nilai di error/log). */
export function getSsoSessionSecret(config: ConfigService): string {
  const secret = config.get<string>("SSO_SESSION_SECRET")?.trim();
  if (!secret || secret.length < MIN_SECRET_LEN) {
    throw new UnauthorizedException("Konfigurasi sesi SSO belum lengkap — fail-closed");
  }
  return secret;
}

/** Terbitkan nilai cookie sesi signed untuk user yang baru lolos guard SSO. */
export function createSsoSessionCookie(
  input: { sub: string; uid: string; role: string; scope: string },
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000)
): string {
  if (!input.sub || !input.uid) {
    throw new UnauthorizedException("Subjek sesi SSO tidak valid — fail-closed");
  }
  const body: SsoSessionBody = {
    sub: input.sub,
    uid: input.uid,
    role: input.role,
    scope: input.scope,
    iat: nowS,
    exp: nowS + SSO_SESSION_TTL_S
  };
  const encoded = b64urlEncode(JSON.stringify(body));
  const sig = createHmac("sha256", secret).update(`v1.${encoded}`).digest("base64url");
  return `v1.${encoded}.${sig}`;
}

/** Verifikasi nilai cookie sesi: format `v1.` + signature HMAC + expiry + exact admin/SIMRS. */
export function verifySsoSessionCookie(raw: string, secret: string, skewS = 60): SsoSessionBody {
  // Cookie mentah lama (user-id tanpa signature) DITOLAK tegas.
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  const [, encoded, sig] = parts as [string, string, string];
  const expected = createHmac("sha256", secret).update(`v1.${encoded}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  let body: SsoSessionBody;
  try {
    body = JSON.parse(b64urlDecode(encoded)) as SsoSessionBody;
  } catch {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  const nowS = Math.floor(Date.now() / 1000);
  if (typeof body.exp !== "number" || typeof body.iat !== "number") {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  if (body.exp + skewS <= nowS || body.iat - skewS > nowS) {
    throw new UnauthorizedException("Sesi SSO kedaluwarsa — login ulang");
  }
  if (!body.sub || !body.uid) throw new UnauthorizedException("Sesi SSO tidak valid");
  // Defense in depth: klaim sesi pun wajib exact admin/SIMRS.
  if (body.role !== "admin" || body.scope !== "SIMRS") {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  return body;
}

/** Flags cookie sesi: HttpOnly;SameSite=Lax;Max-Age=43200;Secure bila https/prod (dipertahankan). */
export function ssoCookieFlags(): string {
  const secure = (process.env.APP_URL ?? "").startsWith("https://") || process.env.NODE_ENV === "production";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SSO_SESSION_TTL_S}${secure ? "; Secure" : ""}`;
}

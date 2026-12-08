/**
 * @file sso-session-cookie.util.ts
 * @path apps/backend/src/modules/auth/sso-session-cookie.util.ts
 * @description Sesi app signed server-validated (tutup H2, OPSI A SA0002 §4.1):
 * cookie `simrs_sso = v1.<body>.<sig>` dengan HMAC-SHA256 (node:crypto built-in,
 * NOL dependency baru). body = { sub, uid, role, scope, iat, exp } (12 jam idle).
 * Guard BE verifikasi signature + expiry + exact admin/SIMRS, lalu attach req.user
 * DAN menandatangani ulang cookie dengan `iat=now` (sliding H2: aktif = selalu
 * hidup, idle > 12 jam = tetap ditendang). Bearer tetap didukung (tanpa re-issue).
 * Cookie mentah lama (user-id tanpa prefix `v1.`) DITOLAK.
 * Grace rotasi: `SSO_SESSION_SECRET` aktif + `SSO_SESSION_SECRET_PREV` opsional
 * diterima selama jendela (default 24 jam sejak proses start), lalu tanda tangani
 * ulang dengan secret aktif — NOL tendangan massal. Secret dari file VPS via env,
 * NOL nilai di code/log; hilang/lemah = fail-closed.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";

export const SSO_COOKIE_NAME = "simrs_sso";
export const SSO_SESSION_TTL_S = 12 * 60 * 60; // 12 jam idle (Max-Age=43200, dipertahankan)
const MIN_SECRET_LEN = 32;
const DEFAULT_PREV_GRACE_S = 24 * 60 * 60; // usul SA-SIMRS-0009 §4 M4 (24 jam)
const PROCESS_START_MS = Date.now(); // grace dihitung sejak proses backend start (= recreate saat rotasi)

export type SsoSessionBody = {
  sub: string;
  uid: string;
  role: string;
  scope: string;
  iat: number;
  exp: number;
};

type CookieResponse = {
  append?: (key: string, value: string) => void;
  setHeader?: (key: string, value: string) => void;
};

function b64urlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

/** Ambil secret aktif — fail-closed bila hilang/lemah (NOL nilai di error/log). */
export function getSsoSessionSecret(config: ConfigService): string {
  const secret = config.get<string>("SSO_SESSION_SECRET")?.trim();
  if (!secret || secret.length < MIN_SECRET_LEN) {
    throw new UnauthorizedException("Konfigurasi sesi SSO belum lengkap — fail-closed");
  }
  return secret;
}

/**
 * Daftar secret yang diterima saat verifikasi (M4): aktif SELALU pertama, secret
 * lama hanya bila environment `SSO_SESSION_SECRET_PREV` terisi, kuat, berbeda,
 * dan masih dalam jendela grace. Jendela = `SSO_SESSION_SECRET_PREV_GRACE_S`
 * (detik, default 86400) sejak proses start; lewat jendela → secret lama diabaikan
 * walau env masih terisi. TANPA nilai secret di log.
 */
export function getSsoSessionSecrets(config: ConfigService): string[] {
  const active = getSsoSessionSecret(config);
  const previous = config.get<string>("SSO_SESSION_SECRET_PREV")?.trim();
  if (!previous || previous.length < MIN_SECRET_LEN || previous === active) return [active];
  const configured = Number(config.get("SSO_SESSION_SECRET_PREV_GRACE_S", DEFAULT_PREV_GRACE_S));
  const graceS = Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_PREV_GRACE_S;
  if (graceS === 0 || Date.now() - PROCESS_START_MS >= graceS * 1000) return [active];
  return [active, previous];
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

/**
 * Verifikasi nilai cookie sesi: format `v1.` + signature HMAC (aktif ATAU secret
 * grace) + expiry + exact admin/SIMRS. Pesan error dibedakan: "kedaluwarsa" vs
 * "tidak valid" agar FE bisa memberi copy yang jujur (SA-SIMRS-0009 §4 M3(ii)).
 */
export function verifySsoSessionCookie(
  raw: string,
  secrets: string | string[],
  skewS = 60
): SsoSessionBody {
  // Cookie mentah lama (user-id tanpa signature) DITOLAK tegas.
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  const [, encoded, sig] = parts as [string, string, string];
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    throw new UnauthorizedException("Sesi SSO tidak valid");
  }
  const candidates = Array.isArray(secrets) ? secrets : [secrets];
  let signatureOk = false;
  for (const secret of candidates) {
    const expected = createHmac("sha256", secret).update(`v1.${encoded}`).digest();
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
      signatureOk = true;
      break;
    }
  }
  if (!signatureOk) throw new UnauthorizedException("Sesi SSO tidak valid");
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

/** Header Set-Cookie tunggal — dipakai controller (login/exchange) DAN guard (slide). */
export function ssoSessionCookieHeader(value: string): string {
  return `${SSO_COOKIE_NAME}=${encodeURIComponent(value)}; ${ssoCookieFlags()}`;
}

/**
 * SA-SIMRS-0014 (D2): header penghapus cookie httpOnly — SATU lokasi flag dengan
 * penerbitan, memastikan Path/Secure identik. FE TIDAK bisa melakukan ini via JS.
 */
export function clearSsoSessionCookieHeader(): string {
  return `${SSO_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${ssoCookieFlags().includes("; Secure") ? "; Secure" : ""}`;
}

/** Tulis cookie sesi ke respons; `append` menjaga Set-Cookie lain tidak tertimpa. */
export function applySsoSessionCookie(res: CookieResponse, value: string): void {
  const header = ssoSessionCookieHeader(value);
  if (typeof res.append === "function") res.append("Set-Cookie", header);
  else if (typeof res.setHeader === "function") res.setHeader("Set-Cookie", header);
}

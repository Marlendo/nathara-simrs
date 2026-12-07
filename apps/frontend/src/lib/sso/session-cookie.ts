/**
 * @file session-cookie.ts
 * @path apps/frontend/src/lib/sso/session-cookie.ts
 * @description Validitas RINGAN cookie sesi `simrs_sso` untuk Next middleware (Edge):
 * cek format `v1.<body>.<sig>`, klaim admin/SIMRS, iat/exp + skew — BUKAN sekadar
 * keberadaan cookie (akar bug SA-SIMRS-0009 §4(4a)). TANPA secret di FE/Edge:
 * tanda tangan HMAC tetap diverifikasi otoritatif oleh guard backend. Bedakan
 * `expired` (pesan "sesi habis") dari `invalid`/`missing` agar tidak loop buta.
 * Edge-safe: HANYA `atob`/`TextDecoder` (TANPA node:crypto, TANPA Buffer).
 */

export type SsoSessionValidity = "valid" | "expired" | "invalid" | "missing";

const SSO_SESSION_COOKIE = "simrs_sso";
const CLOCK_SKEW_S = 60; // selaras SSO_CLOCK_SKEW_S backend

function decodeBody(encoded: string): Record<string, unknown> | null {
  try {
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Status validitas cookie tanpa memaktirkan nilai/secret ke log atau response. */
export function ssoSessionValidity(
  raw: string | null | undefined,
  nowMs: number = Date.now()
): SsoSessionValidity {
  if (!raw) return "missing";
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) return "invalid";
  if (!/^[A-Za-z0-9_-]+$/.test(parts[2])) return "invalid";
  const body = decodeBody(parts[1]);
  if (!body) return "invalid";
  const { sub, uid, role, scope, iat, exp } = body;
  if (typeof sub !== "string" || !sub || typeof uid !== "string" || !uid) return "invalid";
  if (role !== "admin" || scope !== "SIMRS") return "invalid";
  if (typeof iat !== "number" || typeof exp !== "number") return "invalid";
  const nowS = Math.floor(nowMs / 1000);
  if (exp + CLOCK_SKEW_S <= nowS) return "expired";
  if (iat - CLOCK_SKEW_S > nowS) return "invalid";
  return "valid";
}

export { SSO_SESSION_COOKIE };

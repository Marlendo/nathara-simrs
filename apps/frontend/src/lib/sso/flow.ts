/**
 * @file flow.ts — Initiate OIDC/PKCE S256 + util alur SSO Nathara SIMRS.
 * @path apps/frontend/src/lib/sso/flow.ts
 * @description SSOT plan/sa_simrs_0004_initiate_pkce.md §5.1/§5.2/§6(a):
 *   `/api/auth/login` → 302 ke `https://sso.nathara.ac.id/login` DENGAN konteks
 *   (`client_id=simrs`, `redirect_uri` exact, scope KOSONG, state, code_challenge S256).
 *   `state` + `verifier` + `next` dipegang cookie flow httpOnly 30 menit, sekali pakai
 *   (SA-SIMRS-0009 approval: perpanjang wajar dari 10 mnt agar user yang lama di
 *   layar IdP / "Lanjutkan" tidak kena sso-state; anti-replay tetap sekali pakai).
 *   HANYA `node:crypto` built-in — NOL dependency baru, NOL nilai secret.
 *   AUD DICABUT TOTAL (human FINAL 2026-12-07): NOL param `aud` di sini maupun di guard.
 *   Scope sengaja dikosongkan per jawaban resmi PM-Production (B): layanan SSO terpisah,
 *   otorisasi memakai klaim JWT (role/scope), BUKAN parameter `scope` authorize.
 */

import { createHash, randomBytes } from "node:crypto";

/** CLIENT_ID final ditentukan human 2026-12-07 (bukan kandidat, bukan tebakan). */
export const SSO_CLIENT_ID = "simrs";

/** Target initiate = template §6(a) yang dikunci (BUKAN derive api…/authorize sibling). */
export const SSO_AUTHORIZE_URL = "https://sso.nathara.ac.id/login";

/** Callback publik exact (allowlist prod SUDAH terdaftar + auth di-restart oleh human). */
export const SSO_CALLBACK_URL = "https://simrs.nathara.ac.id/auth/callback";

/** Basis publik untuk redirect hasil — dikunci ke domain app (anti host-header injection). */
export const SSO_APP_BASE = "https://simrs.nathara.ac.id";

export const SSO_FLOW_MAX_AGE_S = 30 * 60; // grace alur IdP: 30 mnt (dulu 10 mnt)

export const FLOW_STATE_COOKIE = "simrs-sso-state";
export const FLOW_VERIFIER_COOKIE = "simrs-sso-verifier";
export const FLOW_NEXT_COOKIE = "simrs-sso-next";

/** Prefix halaman SIMRS yang boleh jadi tujuan `next` (§5.1-3, exact per spec). */
const SAFE_NEXT_RE =
  /^\/(dashboard|admin|doctor|staff|appointments|patients|visits|medical-records|prescriptions|billing|files|laboratory|radiology|reports|hospital-admin|system-admin)(\/|$)/;

/** Route yang SELALU ditolak sebagai `next` meski overlapping prefix. */
const DENIED_NEXT_RE = /^\/(login|auth|signup|patient-login|portal|patient)(\/|$)/;

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** state 32 byte acak (43 char b64url) — sekali pakai. */
export function createState(): string {
  return b64url(randomBytes(32));
}

/** PKCE S256: verifier 64 byte acak, challenge = b64url(sha256(verifier)). */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(64));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

/**
 * `next` aman: tolak `//evil`, skema absolut, backslash, `..`, route non-allowlist,
 * serta /login|/auth/*|/signup|/patient-login|/portal/*|/patient/*. Default /dashboard.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/dashboard";
  if (raw.startsWith("//") || raw.includes("\\") || raw.includes("..")) return "/dashboard";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return "/dashboard";
  if (DENIED_NEXT_RE.test(raw)) return "/dashboard";
  if (raw === "/") return raw;
  if (!SAFE_NEXT_RE.test(raw)) return "/dashboard";
  return raw;
}

/**
 * URL authorize dengan konteks PKCE penuh — TANPA `aud`, scope KOSONG.
 * PM-Production (B): portal SSO memakai klaim JWT untuk otorisasi, bukan param scope.
 */
export function buildAuthorizeUrl(input: { state: string; codeChallenge: string }): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: SSO_CLIENT_ID,
    redirect_uri: SSO_CALLBACK_URL,
    // Sengaja KOSONG (bukan "openid profile email") — kontrak PM-Production (B).
    scope: "",
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256"
  });
  return `${SSO_AUTHORIZE_URL}?${params.toString()}`;
}

/** Flag cookie flow: httpOnly, SameSite=Lax, Secure, Path=/, Max-Age=1800 (30 mnt). */
export function flowCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: true,
    path: "/",
    maxAge: SSO_FLOW_MAX_AGE_S
  };
}

/** Cookie flow dihapus setelah tukar-kode (single-use `state`/`verifier`). */
export function clearFlowCookies(response: import("next/server").NextResponse): void {
  for (const name of [FLOW_STATE_COOKIE, FLOW_VERIFIER_COOKIE, FLOW_NEXT_COOKIE]) {
    response.cookies.set({ ...flowCookieOptions(), name, value: "", maxAge: 0 });
  }
}

/** URL ke /login dengan kode error jujur (domain dikunci, bukan request.url). */
export function loginFailureUrl(error: string): URL {
  const url = new URL("/login", SSO_APP_BASE);
  url.searchParams.set("error", error);
  return url;
}

/** URL tujuan pasca-login: `next` sudah lewat safeNext dua kali (defense in depth). */
export function loginSuccessUrl(next: string): URL {
  return new URL(safeNext(next), SSO_APP_BASE);
}

/** Endpoint BFF backend: meneruskan tukar-code ke edge sso-token (authorization_code). */
export function exchangeEndpoint(): string {
  const internal = (process.env.INTERNAL_API_URL?.trim() || "http://backend:4000").replace(/\/+$/, "");
  return `${internal}/v1/auth/sso/exchange`;
}

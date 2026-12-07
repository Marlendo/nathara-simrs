/**
 * @file route.ts — /auth/callback: mesin OIDC SSO Nathara SIMRS (menggantikan hash-implicit).
 * @path apps/frontend/src/app/auth/callback/route.ts
 * @description §5.2: terima `?code&state` → cocokkan `state` dengan cookie flow →
 *   POST ke BFF backend `/v1/auth/sso/exchange` (grant_type=pkce + apikey anon,
 *   TANPA service_role) → backend verifikasi RS256/JWKS + iss + role/scope exact
 *   (TANPA aud) + upsert + cookie sesi H2 → 302 ke `safeNext()`.
 *   Cookie flow sekali pakai dihapus di semua cabang. Refresh token TIDAK ke browser.
 *   NOL `access_token` dari `window.location.hash`, NOL form kredensial.
 *
 *   DEV-SIMRS-0009: `clearFlowCookies()` memakai `ResponseCookies.replace()` yang
 *   MENGHAPUS seluruh header Set-Cookie. Cookie sesi WAJIB ditaruh SESUDAH pembersihan.
 *   State juga diklaim sekali pakai di proses ini agar callback replay tidak menukar
 *   ulang `code` (code edge sekali pakai).
 */
import { NextResponse, type NextRequest } from "next/server";

import {
  clearFlowCookies,
  exchangeEndpoint,
  FLOW_NEXT_COOKIE,
  FLOW_STATE_COOKIE,
  FLOW_VERIFIER_COOKIE,
  loginFailureUrl,
  loginSuccessUrl,
  safeNext,
  SSO_FLOW_MAX_AGE_S
} from "@/lib/sso/flow";

export const dynamic = "force-dynamic";

/** Nama cookie sesi — identik dengan `SSO_COOKIE_NAME` di backend (tanpa import lintas app). */
const SSO_SESSION_COOKIE = "simrs_sso";

/**
 * Klaim `state` sekali pakai sebelum fetch. Double-submit/replay callback tidak
 * boleh memakai `code` yang sama dua kali (edge menolak code sekali pakai).
 * `inflightStates` menyatukan klik ganda yang masih berjalan: yang kedua menunggu
 * hasil exchange pertama (bukan dihukum sso-state); cookie flow otoritas utama.
 */
const claimedStates = new Map<string, number>();
const completedStates = new Map<string, number>();
const inflightStates = new Map<string, Promise<string | null>>(); // null = sukses, selain itu = kode error
// Sama dengan umur cookie flow (30 mnt): double-klik / back+klik tidak memakai
// `code` sekali pakai dua kali, dan tidak dihukum dengan sso-state saat grace.
const CLAIM_TTL_MS = SSO_FLOW_MAX_AGE_S * 1000;

function claimState(state: string): boolean {
  const now = Date.now();
  for (const [key, at] of claimedStates) {
    if (now - at > CLAIM_TTL_MS) claimedStates.delete(key);
  }
  for (const [key, at] of completedStates) {
    if (now - at > CLAIM_TTL_MS) completedStates.delete(key);
  }
  if (claimedStates.has(state) || inflightStates.has(state)) return false;
  claimedStates.set(state, now);
  return true;
}

function failure(error: string): NextResponse {
  const response = NextResponse.redirect(loginFailureUrl(error), 302);
  clearFlowCookies(response);
  return response;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return failure("sso-cancelled");

  const code = params.get("code") ?? "";
  const returnedState = params.get("state") ?? "";
  const flowState = request.cookies.get(FLOW_STATE_COOKIE)?.value ?? "";
  const codeVerifier = request.cookies.get(FLOW_VERIFIER_COOKIE)?.value ?? "";
  const rawNext = request.cookies.get(FLOW_NEXT_COOKIE)?.value ?? "";

  if (!code || !returnedState || !flowState || !codeVerifier || returnedState !== flowState) {
    return failure("sso-state");
  }

  let next = "/dashboard";
  try {
    next = safeNext(decodeURIComponent(rawNext));
  } catch {
    next = "/dashboard";
  }

  // Klik ganda saat exchange pertama masih berjalan → ikut hasilnya, TANPA
  // exchange kedua dan TANPA pesan "sso-state" (jangan hukum klik ganda user).
  const inflight = inflightStates.get(returnedState);
  if (inflight) {
    const error = await inflight.catch(() => "sso-failed");
    return error ? failure(error) : NextResponse.redirect(loginSuccessUrl(next), 302);
  }

  if (!claimState(returnedState)) {
    // Replay: sesi sudah terbit → lanjutkan tanpa exchange kedua. Tanpa sesi,
    // gagal tertutup sebagai state mismatch (harus initiate ulang dari /login).
    if (
      completedStates.has(returnedState) ||
      request.cookies.get(SSO_SESSION_COOKIE)?.value?.startsWith("v1.")
    ) {
      return NextResponse.redirect(loginSuccessUrl(next), 302);
    }
    return failure("sso-state");
  }

  // Satu exchange per state — promise dibagikan ke request kembar (lihat inflight).
  let sessionCookie: string | null = null;
  const exchangeTask = (async (): Promise<string | null> => {
    try {
      const exchange = await fetch(exchangeEndpoint(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, state: returnedState, codeVerifier })
      });
      if (!exchange.ok) {
        let message = "";
        try {
          const payload = (await exchange.json()) as { error?: { message?: string } };
          message = payload?.error?.message ?? "";
        } catch {
          message = "";
        }
        if (exchange.status === 403) return "forbidden";
        if (exchange.status === 503 || /belum dikonfigurasi/i.test(message)) return "sso-not-configured";
        return "sso-failed";
      }
      sessionCookie = exchange.headers.get("set-cookie");
      return null; // sukses
    } catch {
      return "sso-failed";
    }
  })();
  inflightStates.set(returnedState, exchangeTask);
  let error: string | null;
  try {
    error = await exchangeTask;
  } finally {
    inflightStates.delete(returnedState);
  }
  if (error) return failure(error);

  completedStates.set(returnedState, Date.now());
  const response = NextResponse.redirect(loginSuccessUrl(next), 302);
  // PENTING (0009): Next.js ResponseCookies.replace() saat clearFlowCookies()
  // MENGHAPUS semua header Set-Cookie — termasuk cookie sesi. Bersihkan DULU,
  // baru sertakan cookie sesi signed backend (httpOnly) apa adanya.
  clearFlowCookies(response);
  if (sessionCookie) response.headers.append("set-cookie", sessionCookie);
  return response;
}

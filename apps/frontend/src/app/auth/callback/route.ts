/**
 * @file route.ts — /auth/callback: mesin OIDC SSO Nathara SIMRS (menggantikan hash-implicit).
 * @path apps/frontend/src/app/auth/callback/route.ts
 * @description §5.2: terima `?code&state` → cocokkan `state` dengan cookie flow →
 *   POST ke BFF backend `/v1/auth/sso/exchange` (grant_type=pkce + apikey anon,
 *   TANPA service_role) → backend verifikasi RS256/JWKS + iss + role/scope exact
 *   (TANPA aud) + upsert + cookie sesi H2 → 302 ke `safeNext()`.
 *   Cookie flow sekali pakai dihapus di semua cabang. Refresh token TIDAK ke browser.
 *   NOL `access_token` dari `window.location.hash`, NOL form kredensial.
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
  safeNext
} from "@/lib/sso/flow";

export const dynamic = "force-dynamic";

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
      if (exchange.status === 403) return failure("forbidden");
      if (exchange.status === 503 || /belum dikonfigurasi/i.test(message)) {
        return failure("sso-not-configured");
      }
      return failure("sso-failed");
    }

    const response = NextResponse.redirect(loginSuccessUrl(next), 302);
    // Cookie sesi H2 ditandatangani backend (httpOnly) — diteruskan apa adanya.
    const sessionCookie = exchange.headers.get("set-cookie");
    if (sessionCookie) response.headers.append("set-cookie", sessionCookie);
    clearFlowCookies(response);
    return response;
  } catch {
    return failure("sso-failed");
  }
}

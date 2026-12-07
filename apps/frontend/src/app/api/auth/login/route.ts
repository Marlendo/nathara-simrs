/**
 * @file route.ts — GET /api/auth/login: initiate login SSO Nathara SIMRS (publik).
 * @path apps/frontend/src/app/api/auth/login/route.ts
 * @description §5.1: bangun state + PKCE S256 (node:crypto, NOL dep baru), simpan
 *   `state`/`verifier`/`next` di cookie flow httpOnly 10 mnt, lalu 302 ke
 *   `https://sso.nathara.ac.id/login?response_type=code&client_id=simrs&...`
 *   (konteks lengkap = layar "Lanjutkan ke SIMRS"). NOL form email/password.
 */
import { NextResponse, type NextRequest } from "next/server";

import {
  buildAuthorizeUrl,
  createPkcePair,
  createState,
  flowCookieOptions,
  FLOW_NEXT_COOKIE,
  FLOW_STATE_COOKIE,
  FLOW_VERIFIER_COOKIE,
  safeNext
} from "@/lib/sso/flow";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const state = createState();
  const { verifier, challenge } = createPkcePair();

  // NextResponse.redirect default 307 — kontrak §5.1 menentukan 302.
  const response = NextResponse.redirect(buildAuthorizeUrl({ state, codeChallenge: challenge }), 302);
  response.cookies.set({ ...flowCookieOptions(), name: FLOW_STATE_COOKIE, value: state });
  response.cookies.set({ ...flowCookieOptions(), name: FLOW_VERIFIER_COOKIE, value: verifier });
  response.cookies.set({ ...flowCookieOptions(), name: FLOW_NEXT_COOKIE, value: next });
  return response;
}

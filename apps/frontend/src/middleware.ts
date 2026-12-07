/**
 * @file middleware.ts — ditulis ulang SSO (K13/H3).
 * Publik hanya: /, /login, /auth/callback, /403, /maintenance, /api/auth/*
 * (initiate PKCE `/api/auth/login` WAJIB publik agar tidak loop redirect).
 * Selain itu butuh cookie sesi SSO (simrs_sso); role-routing lama (simrs_roles) DIHAPUS,
 * diganti cek klaim server-side. Portal pasien/signup NON-AKTIF -> redirect /login.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = ["/", "/login", "/auth/callback", "/403", "/maintenance", "/api/auth"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

function hasSsoSession(request: NextRequest): boolean {
  return Boolean(request.cookies.get("simrs_sso")?.value);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // API /v1/* ditangani rewrite next.config.ts → backend. Jangan pernah
  // redirect ke /login: 401/403 harus datang dari guard backend, bukan FE (307).
  if (pathname === "/v1" || pathname.startsWith("/v1/")) return NextResponse.next();
  const disabled = ["/signup", "/patient-login", "/portal", "/patient"];
  if (disabled.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (isPublic(pathname)) return NextResponse.next();
  if (!hasSsoSession(request)) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // `v1` harus dikecualikan dari matcher: middleware berjalan SEBELUM beforeFiles rewrite.
  // Aset statis (/favicon.ico, /icon.svg, /manifest.webmanifest) JANGAN lewat guard sesi:
  // redirect 307 ke /login membuat browser membaca HTML sebagai JSON → Syntax error manifest.
  matcher: [
    "/((?!v1|_next/static|_next/image|favicon.ico|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"
  ]
};

/**
 * @file auth-session.ts — DIMATIKAN (H3/K13 migrasi SSO) + [F3] pintu internal.
 * Sesi via httpOnly cookie; establish/clear hanya invalidate cache.
 * SA-SIMRS-0014: logout sungguhan lewat `logoutSso()` (POST server-side),
 * BUKAN `document.cookie` dari JS (no-op untuk cookie httpOnly).
 * F3: `logoutInternal()` memanggil pintu internal; `ensureActiveSession()`
 * memilih SSO dulu (kontrak R4), baru internal — TANPA fallback lintas cookie.
 */
import type { QueryClient } from "@tanstack/react-query";

import { ensureSession, invalidateSession } from "@/lib/api";
import { authStore } from "@/lib/auth-store";
import {
  ensureInternalSession,
  internalMutationHeaders,
  invalidateInternalSession
} from "@/lib/internal-auth-api";
import { roleStore } from "@/lib/role-store";
import { clearPkceFlow } from "@/lib/sso/pkce";
import type { AuthUser } from "@/lib/types";

/** Penanda pintu aktif di memori (bukan cookie, bukan token). */
export type ActiveDoor = "sso" | "internal" | null;
let activeDoor: ActiveDoor = null;

export function getActiveDoor(): ActiveDoor {
  return activeDoor;
}

/** Bersihkan cache/klien SAJA. Cookie dihapus oleh BE via logout per pintu. */
export function clearAuthSession(queryClient?: QueryClient) {
  // SA-SIMRS-0015: cache `ensureSession()` juga ikut di-reset — sebelumnya
  // user lama bisa tersisa in-memory sesudah logout (invalidateSession dormant).
  invalidateSession();
  invalidateInternalSession();
  activeDoor = null;
  authStore.clear();
  roleStore.clear();
  queryClient?.removeQueries({ queryKey: ["auth-me"] });
  queryClient?.removeQueries({ queryKey: ["my-profile"] });
}

let logoutInflight: Promise<boolean> | null = null;

/**
 * SA-SIMRS-0014 (D2): satu pintu logout SSO FE — POST ke BE dulu, baru bersihkan
 * sessionStorage PKCE + cache, lalu caller boleh redirect. Cookie `simrs_sso`
 * httpOnly dihapus server-side (Set-Cookie Max-Age=0); JS TIDAK bisa menghapusnya.
 * Gagal/jaringan putus → kembalikan false, JANGAN beri pesan "sudah logout".
 */
export function logoutSso(queryClient?: QueryClient): Promise<boolean> {
  if (logoutInflight) return logoutInflight;
  const task = (async () => {
    try {
      const response = await fetch("/v1/auth/sso/logout", {
        method: "POST",
        credentials: "include"
      });
      if (!response.ok) return false;
    } catch {
      return false;
    }
    clearPkceFlow();
    clearAuthSession(queryClient);
    return true;
  })().finally(() => {
    logoutInflight = null;
  });
  logoutInflight = task;
  return task;
}

let logoutInternalInflight: Promise<boolean> | null = null;

/**
 * [F3] Logout pintu internal: POST /v1/auth/internal/logout dengan double-submit
 * CSRF. BE mencabut sesi + menghapus `simrs_staff` DAN `simrs_csrf`; TIDAK
 * menyentuh `simrs_sso` (kontrak S7/AT-10).
 */
export function logoutInternal(queryClient?: QueryClient): Promise<boolean> {
  if (logoutInternalInflight) return logoutInternalInflight;
  const task = (async () => {
    try {
      const response = await fetch("/v1/auth/internal/logout", {
        method: "POST",
        credentials: "include",
        headers: internalMutationHeaders()
      });
      if (!response.ok) return false;
    } catch {
      return false;
    }
    clearAuthSession(queryClient);
    return true;
  })().finally(() => {
    logoutInternalInflight = null;
  });
  logoutInternalInflight = task;
  return task;
}

/** Satu pintu logout FE: pilih endpoint sesuai pintu yang sedang aktif. */
export function logoutActiveSession(queryClient?: QueryClient): Promise<boolean> {
  return activeDoor === "internal" ? logoutInternal(queryClient) : logoutSso(queryClient);
}

/** Dipanggil setelah login internal sukses (sebelum navigate). */
export function establishInternalSession(queryClient?: QueryClient): void {
  invalidateSession();
  invalidateInternalSession();
  activeDoor = "internal";
  queryClient?.removeQueries({ queryKey: ["auth-me"] });
}

/**
 * [F3] Resolusi pintu FE: SSO deterministik menang bila kedua cookie ada,
 * internal HANYA dipakai bila `simrs_sso` tidak menghasilkan sesi (kontrak R4).
 * `ssoOnly` dipakai halaman `/system-admin` (default deny untuk internal).
 */
export async function ensureActiveSession(options?: {
  ssoOnly?: boolean;
}): Promise<AuthUser | null> {
  const sso = await ensureSession();
  if (sso) {
    activeDoor = "sso";
    return sso;
  }
  if (options?.ssoOnly) {
    activeDoor = null;
    return null;
  }
  const internal = await ensureInternalSession();
  activeDoor = internal ? "internal" : null;
  return internal;
}

/** queryFn shell — memakai resolver yang sama dengan guard router. */
export function fetchActiveSession(ssoOnly = false): Promise<AuthUser | null> {
  return ensureActiveSession({ ssoOnly });
}

/**
 * [DEV-SIMRS-0031] Resolusi khusus `/hospital-admin/*`: SSO dicek LEBIH DULU
 * (R3/R4 — SSO deterministik menang, tanpa fallback), baru pintu internal.
 * Putusan akhir (pantul /system-admin vs izinkan internal) ada di pure function
 * `decideHospitalAdminAccess()` yang dipanggil router guard. Cookie httpOnly
 * tidak pernah dibaca JS; `activeDoor` hanya penanda logout di memori.
 */
export async function resolveHospitalAdminSession(): Promise<{
  sso: AuthUser | null;
  internal: AuthUser | null;
}> {
  const sso = await ensureSession();
  if (sso) {
    activeDoor = "sso";
    return { sso, internal: null };
  }
  const internal = await ensureInternalSession();
  activeDoor = internal ? "internal" : null;
  return { sso: null, internal };
}

export function establishAuthSession(
  _accessToken?: string,
  _refreshToken?: string,
  _roles: string[] = [],
  queryClient?: QueryClient
) {
  queryClient?.removeQueries({ queryKey: ["auth-me"] });
  queryClient?.removeQueries({ queryKey: ["my-profile"] });
}

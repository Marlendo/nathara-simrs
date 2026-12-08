/**
 * @file auth-session.ts — DIMATIKAN (H3/K13 migrasi SSO).
 * Sesi via httpOnly cookie; establish/clear hanya invalidate cache.
 * SA-SIMRS-0014: logout sungguhan lewat `logoutSso()` (POST server-side),
 * BUKAN `document.cookie` dari JS (no-op untuk cookie httpOnly).
 */
import type { QueryClient } from "@tanstack/react-query";
import { invalidateSession } from "@/lib/api";
import { authStore } from "@/lib/auth-store";
import { roleStore } from "@/lib/role-store";
import { clearPkceFlow } from "@/lib/sso/pkce";

/** Bersihkan cache/klien SAJA. Cookie dihapus oleh BE via `logoutSso()`. */
export function clearAuthSession(queryClient?: QueryClient) {
  // SA-SIMRS-0015: cache `ensureSession()` juga ikut di-reset — sebelumnya
  // user lama bisa tersisa in-memory sesudah logout (invalidateSession dormant).
  invalidateSession();
  authStore.clear();
  roleStore.clear();
  queryClient?.removeQueries({ queryKey: ["auth-me"] });
  queryClient?.removeQueries({ queryKey: ["my-profile"] });
}

let logoutInflight: Promise<boolean> | null = null;

/**
 * SA-SIMRS-0014 (D2): satu pintu logout FE — POST ke BE dulu, baru bersihkan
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

export function establishAuthSession(_accessToken?: string, _refreshToken?: string, _roles: string[] = [], queryClient?: QueryClient) {
  queryClient?.removeQueries({ queryKey: ["auth-me"] });
  queryClient?.removeQueries({ queryKey: ["my-profile"] });
}

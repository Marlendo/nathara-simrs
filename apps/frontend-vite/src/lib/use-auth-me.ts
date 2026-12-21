/**
 * @file use-auth-me.ts
 * @path apps/frontend-vite/src/lib/use-auth-me.ts
 * @description SA-SIMRS-0025: SATU sumber query profil sesi (`auth-me`).
 *   Sebelumnya 4 komponen (app-layout, dashboard-shell, dashboard, admin) masing-
 *   masing membuat query `["auth-me"]` dengan queryFn/Retry/staleTime berbeda —
 *   admin bahkan memakai `fetchMe()` axios yang SSO-only dan selalu 401 untuk
 *   staff internal, memicu probe 401 + retry. Hook ini memakai resolver dua
 *   pintu yang sama dengan guard router (`fetchActiveSession`) + cache 60 detik.
 */
import { useQuery } from "@tanstack/react-query";

import { fetchActiveSession } from "@/lib/auth-session";

/**
 * Kunci dipisah per mode: halaman `/system-admin` butuh `ssoOnly=true`
 * (default deny internal); area lain memakai resolver SSO→internal.
 * `removeQueries({ queryKey: ["auth-me"] })` di `auth-session.ts` tetap
 * mencocokkan kedua kunci karena React Query mencocokkan prefix.
 */
export const AUTH_ME_QUERY_KEY = ["auth-me"] as const;

export function useAuthMe(ssoOnly = false) {
  return useQuery({
    queryKey: [AUTH_ME_QUERY_KEY[0], ssoOnly ? "sso-only" : "resolved"] as const,
    queryFn: () => fetchActiveSession(ssoOnly),
    retry: false,
    staleTime: 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false
  });
}

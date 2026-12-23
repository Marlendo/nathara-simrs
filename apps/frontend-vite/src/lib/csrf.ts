/**
 * @file csrf.ts
 * @path apps/frontend-vite/src/lib/csrf.ts
 * @description Pembaca cookie double-submit `simrs_csrf` (sengaja NON-HttpOnly).
 *   Modul netral yang dipakai `lib/api.ts` (interceptor axios) DAN
 *   `lib/internal-auth-api.ts` (fetch pintu internal) — mencegah circular import
 *   `api.ts ↔ internal-auth-api.ts`. TIDAK pernah membaca cookie sesi
 *   `simrs_staff` / `simrs_sso` (HttpOnly).
 */

export const CSRF_COOKIE = "simrs_csrf";

/** Baca cookie CSRF (sengaja NON-HttpOnly). Tidak pernah membaca `simrs_staff`. */
export function readCsrfToken(): string {
  if (typeof document === "undefined") return "";
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === CSRF_COOKIE) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return "";
}

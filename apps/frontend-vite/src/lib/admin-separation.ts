/**
 * @file admin-separation.ts — [SA-SIMRS-0026 / FASE A] pemutus area admin.
 * @path apps/frontend-vite/src/lib/admin-separation.ts
 * @description Logika murni (tanpa DOM/fetch): `/admin/*` adalah SSO-only legacy.
 *   Principal internal dipantulkan ke `/dashboard` SEBELUM komponen/query halaman
 *   dipasang (mencegah probe 401). SSO non-kanonis → 403 (default deny).
 *   Area `/hospital-admin/*` sudah dihapus — putusan tombstone ada di
 *   `lib/nav/legacy-redirects.ts`.
 */
import type { AuthUser } from "@/lib/types";

export type AdminAreaDecision =
  | { action: "allow" }
  | { action: "redirect-dashboard" }
  | { action: "redirect-login"; error: "session-invalid" }
  | { action: "deny-403" };

/**
 * Flag kanonis `ssoPrincipal` berasal dari `/v1/auth/me` (BE), bukan tebakan
 * dari `roles` lokal. Internal TIDAK pernah `ADMIN_SSO` (invariant I2).
 */
export function decideAdminAreaAccess(
  sso: AuthUser | null,
  internal: AuthUser | null
): AdminAreaDecision {
  if (sso) {
    return sso.ssoPrincipal === "ADMIN_SSO"
      ? { action: "allow" }
      : { action: "deny-403" };
  }
  if (!internal) return { action: "redirect-login", error: "session-invalid" };
  return { action: "redirect-dashboard" };
}

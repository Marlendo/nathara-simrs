/**
 * @file admin-separation.ts — [DEV-SIMRS-0031] pemutus akses area rumah sakit.
 * @path apps/frontend-vite/src/lib/admin-separation.ts
 * @description Logika murni (tanpa DOM/fetch) untuk memisahkan principal:
 *   `ADMIN_SSO` tidak pernah masuk `/hospital-admin/*` (dipantulkan ke
 *   `/system-admin`), sedangkan `INTERNAL_STAFF` dengan peran `HOSPITAL_ADMIN`
 *   tetap diizinkan. Semua keputusan memakai flag kanonis dari backend
 *   (`AuthUser.ssoPrincipal`), bukan tebakan dari `roles` lokal.
 * @see plan/dev_simrs_0031_admin_separation.md · plan/sa_simrs_0020_f1_contract.md §2.2
 */
import { isHospitalAdminPrincipal } from "@/lib/dashboard-routes";
import type { AuthUser } from "@/lib/types";

export type HospitalAdminDecision =
  | { action: "allow-internal" }
  | { action: "redirect-system-admin" }
  | { action: "redirect-login"; error: "session-invalid" }
  | { action: "deny-403" };

/**
 * [SA-SIMRS-0025] Putusan guard area `/admin/*` (legacy AppLayout).
 * Endpoint data `/admin` adalah SSO-only — principal internal pasti 401.
 * Karena itu internal DIPANTULKAN ke `/hospital-admin` SEBELUM halaman/query
 * admin dipasang (bukan 401 → probe → retry storm). SSO non-kanonis → 403.
 */
export type AdminAreaDecision =
  | { action: "allow" }
  | { action: "redirect-hospital-admin" }
  | { action: "redirect-login"; error: "session-invalid" }
  | { action: "deny-403" };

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
  return { action: "redirect-hospital-admin" };
}

/**
 * Putusan guard `/hospital-admin/*` dari dua hasil resolver pintu.
 *
 * - R3/R4 (F1): `sso` deterministik menang bila `/v1/auth/me` sah; TANPA fallback
 *   ke pintu internal. Jadi bila dua cookie ada, SSO tetap menang → pantul.
 * - `ADMIN_SSO` → `/system-admin` (bukan 403 biasa, sesuai keputusan human).
 * - Sesi SSO non-kanonis → 403 (default deny, tidak dibawa ke area internal).
 * - Tanpa sesi internal → `/login?error=session-invalid` dengan `next` asli.
 * - Internal tanpa `HOSPITAL_ADMIN` (atau role reserved) → 403 (default deny).
 */
export function decideHospitalAdminAccess(
  sso: AuthUser | null,
  internal: AuthUser | null
): HospitalAdminDecision {
  if (sso) {
    return sso.ssoPrincipal === "ADMIN_SSO"
      ? { action: "redirect-system-admin" }
      : { action: "deny-403" };
  }
  if (!internal) return { action: "redirect-login", error: "session-invalid" };
  if (!isHospitalAdminPrincipal(internal.roles, internal.ssoPrincipal)) {
    return { action: "deny-403" };
  }
  return { action: "allow-internal" };
}

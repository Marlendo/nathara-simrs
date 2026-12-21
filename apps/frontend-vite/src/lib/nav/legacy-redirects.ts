/**
 * @file legacy-redirects.ts — [SA-SIMRS-0026 / FASE A] tombstone `/hospital-admin`.
 * @path apps/frontend-vite/src/lib/nav/legacy-redirects.ts
 * @description Fungsi MURNI (tanpa DOM/fetch/router): peta path lama → path baru
 *   + putusan principal-aware. Dipanggil `beforeLoad` tombstone yang SELALU
 *   `throw redirect()` — TIDAK pernah mengimpor/merender halaman lama.
 *
 *   Addendum security 1ac39e8 F-3/F-4: `ssoPrincipal === "ADMIN_SSO"` untuk
 *   cabang SSO, SSO non-kanonis → `/403`, `safeNext(target)` dipanggil ulang.
 */
import { safeNext } from "@/lib/sso/pkce";
import type { AuthUser } from "@/lib/types";

export type LegacyDecision =
  | { action: "redirect"; to: string }
  | { action: "system-admin" }
  | { action: "login"; next: string }
  | { action: "deny-403" };

const LEGACY_PATH_MAP: Readonly<Record<string, string>> = Object.freeze({
  "": "/dashboard",
  settings: "/dashboard/profile",
  staff: "/dashboard/staff",
  departments: "/dashboard/departments",
  "reports/daily": "/dashboard/reports/daily",
  visits: "/dashboard/visits",
  rooms: "/dashboard/rooms",
  occupancy: "/dashboard/occupancy",
  guarantors: "/dashboard/guarantors",
  quality: "/dashboard/quality",
  analytics: "/dashboard/analytics",
  etl: "/system-admin/etl",
  "role-matrix": "/system-admin/role-matrix"
});

/**
 * Peta tabel SA-0026 §7. Path yang tidak dikenal (termasuk kosong) → `/dashboard`.
 * `visits/<id>[/closure|/resume]` dipetakan per-prefix agar bookmark dinamis tidak
 * jatuh ke fallback. Target TIDAK PERNAH berawalan `/hospital-admin`.
 */
export function mapLegacyHospitalAdminPath(splat: string): string {
  const key = (splat ?? "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (key.startsWith("visits/")) return `/dashboard/${key}`;
  return LEGACY_PATH_MAP[key] ?? "/dashboard";
}

/**
 * Putusan tombstone. `search` (tanpa '?') dipertahankan pada redirect internal,
 * dan dibungkus `safeNext()` pada redirect login (defense-in-depth).
 */
export function resolveLegacyDecision(
  target: string,
  me: AuthUser | null,
  search = ""
): LegacyDecision {
  const safeTarget = safeNext(target);
  const nextWithSearch = search ? `${safeTarget}?${search}` : safeTarget;

  if (!me) return { action: "login", next: safeNext(nextWithSearch) };

  if (me.ssoPrincipal === "ADMIN_SSO") {
    if (safeTarget.startsWith("/system-admin")) return { action: "redirect", to: safeTarget };
    return { action: "system-admin" };
  }

  // Sesi SSO non-kanonis TIDAK pernah dilanjutkan ke area internal.
  if (me.ssoPrincipal === "STANDARD") return { action: "deny-403" };

  // Internal: redirect ke path baru; `requireEntry(target)` yang memutus 403.
  // Query string dipertahankan router via `search: true` di tombstone.
  return { action: "redirect", to: safeTarget };
}

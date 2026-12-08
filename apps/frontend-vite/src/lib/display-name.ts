/**
 * @file display-name.ts
 * @path apps/frontend-vite/src/lib/display-name.ts
 * @description SA-SIMRS-0017: SATU helper nama tampilan — NAMA SAJA.
 *   Tidak pernah merender email, sub/UUID, token, atau fallback lama.
 *   `displayName` dari BE bernilai "" bila nama di DB masih fallback/sintetis;
 *   helper inilah yang menerjemahkannya ke label rapi "Pengguna SIMRS".
 */

export const DISPLAY_NAME_FALLBACK = "Pengguna SIMRS";

type DisplayNameSource = {
  name?: string | null;
  /** Dari `GET /auth/me` (SA-0017). "" = jangan pakai `name` apa pun. */
  displayName?: string | null;
};

export function displayName(user?: DisplayNameSource | null): string {
  if (!user) return DISPLAY_NAME_FALLBACK;
  // Kehadiran field (meski "") = sinyal BE, lebih otoritatif dari `name` mentah.
  const raw =
    typeof user.displayName === "string"
      ? user.displayName.trim()
      : typeof user.name === "string"
        ? user.name.trim()
        : "";
  if (!raw) return DISPLAY_NAME_FALLBACK;
  // Pertahanan ekstra: email/UUID/sub tidak boleh lolos jadi nama tampilan.
  if (raw.includes("@") || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(raw)) return DISPLAY_NAME_FALLBACK;
  return raw;
}

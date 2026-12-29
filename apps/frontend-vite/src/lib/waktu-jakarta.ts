/**
 * @file waktu-jakarta.ts
 * @path apps/frontend-vite/src/lib/waktu-jakarta.ts
 * @description Helper waktu Asia/Jakarta (UTC+7, tanpa DST) — nol dependency, Intl bawaan.
 *   Kontrak kirim→simpan→tampil janji temu & antrean (UAT 28 Des 2026):
 *   input `datetime-local` naive ditafsirkan WIB, dikirim dengan offset `+07:00`.
 */

const TZ = "Asia/Jakarta";
const NAIVE_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

function partsOf(date: Date, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...options }).formatToParts(date);
  const result: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") result[part.type] = part.value;
  return result;
}

/** `YYYY-MM-DD` hari ini menurut Asia/Jakarta (bukan UTC). */
export function jakartaDateToday(): string {
  const p = partsOf(new Date(), { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.year}-${p.month}-${p.day}`;
}

/** `"YYYY-MM-DDTHH:mm"` → instant ISO dengan offset `+07:00`. */
export function localInputToJakartaIso(value: string): string {
  if (!NAIVE_LOCAL.test(value)) return value;
  const normalized = value.length === 16 ? `${value}:00` : value;
  const parsed = new Date(`${normalized}+07:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

/** Instant ISO → `"YYYY-MM-DDTHH:mm"` dalam Asia/Jakarta (prefill `datetime-local`). */
export function jakartaInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsOf(date, {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** `"HH:mm"` dalam Asia/Jakarta untuk chip jadwal dokter. */
export function jakartaTimeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsOf(date, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${p.hour}:${p.minute}`;
}

export function formatJakartaDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  const p = partsOf(date, {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  return `${p.day}/${p.month}/${p.year}, ${p.hour}.${p.minute} WIB`;
}

export function formatJakartaDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  const p = partsOf(date, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.day}/${p.month}/${p.year}`;
}

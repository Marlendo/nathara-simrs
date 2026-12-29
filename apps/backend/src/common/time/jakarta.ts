/**
 * @file jakarta.ts
 * @path apps/backend/src/common/time/jakarta.ts
 * @description Helper waktu Asia/Jakarta (UTC+7, tanpa DST) — nol dependency.
 *   Dipakai janji temu & antrean agar kirim, simpan, penomoran, dan dashboard
 *   memakai hari kalender yang sama (UAT 28 Des 2026).
 */

import { BadRequestException } from "@nestjs/common";

export const JAKARTA_TZ = "Asia/Jakarta";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const EXPLICIT_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/i;

/** `YYYY-MM-DD` pada hari kalender Asia/Jakarta (bukan toISOString UTC). */
export function jakartaDayKey(date: Date | string = new Date()): string {
  const instant = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(instant.getTime())) throw new BadRequestException("Invalid date");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Window `[00:00+07:00, 00:00+07:00 + 24j)` untuk satu hari kalender Jakarta. */
export function jakartaDayWindow(dayKey: string): { dayKey: string; from: Date; to: Date } {
  if (!DATE_ONLY.test(dayKey)) throw new BadRequestException("Format tanggal wajib YYYY-MM-DD");
  const from = new Date(`${dayKey}T00:00:00+07:00`);
  if (Number.isNaN(from.getTime())) throw new BadRequestException("Tanggal tidak valid");
  return { dayKey, from, to: new Date(from.getTime() + 24 * 60 * 60 * 1000) };
}

/** Window hari Jakarta untuk sebuah instan. */
export function jakartaWindowForInstant(instant: Date): { dayKey: string; from: Date; to: Date } {
  return jakartaDayWindow(jakartaDayKey(instant));
}

export function isDateOnly(value: string): boolean {
  return DATE_ONLY.test(value);
}

export function hasExplicitTimezoneOffset(value: string): boolean {
  return EXPLICIT_OFFSET.test(value);
}

/** Janji temu & datetime ber-offset: menolak string naive tanpa zona. */
export function parseJakartaInstant(value: string, field = "scheduledAt"): Date {
  if (!hasExplicitTimezoneOffset(value)) {
    throw new BadRequestException(`${field} wajib menyertakan zona waktu (contoh: +07:00)`);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`Invalid ${field}`);
  return parsed;
}

/** Antrean: `YYYY-MM-DD` → tengah malam Jakarta; datetime wajib ber-offset eksplisit. */
export function parseQueueDate(value: string): Date {
  if (isDateOnly(value)) return jakartaDayWindow(value).from;
  return parseJakartaInstant(value, "date");
}

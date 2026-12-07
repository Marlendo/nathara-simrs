/**
 * @file etl.types.ts
 * @path apps/backend/src/modules/etl/etl.types.ts
 * @description [F8] Kontrak internal ETL: jendela batch, grup mart, satuan, label jujur.
 * BUKAN daftar indikator manajemen — indikator final DITAHAN pemilik dokumen (AC-3).
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import type { Prisma } from "@prisma/client";

export const ETL_SCHEDULE = {
  expression: "0 0 2 * * *",
  cronExpression: "EVERY_DAY_AT_2AM",
  timeZone: "Asia/Jakarta",
  name: "nathara-simrs-etl-daily",
  window: "H-1 — satu hari kalender penuh sebelumnya (Asia/Jakarta, UTC+7 tetap)",
  retry: "Otomatis pada jadwal berikutnya (idempoten) atau POST /v1/etl/run untuk H-1 yang sama",
  backfill: "DILARANG tanpa persetujuan pemilik + backup + jendela henti",
  alert: "Logger.warn label=etl-run-failed + AuditLog OTHER (tanpa nilai data/secret)"
} as const;

export const ETL_GROUPS = ["PELAYANAN", "KEUANGAN", "MUTU", "ANALITIK"] as const;
export type EtlGroup = (typeof ETL_GROUPS)[number];

export const ETL_UNITS = {
  COUNT: "COUNT",
  IDR: "IDR",
  DEFINITION_COUNT: "DEFINITION_COUNT"
} as const;
export type EtlUnit = (typeof ETL_UNITS)[keyof typeof ETL_UNITS];

export type EtlTrigger = "SCHEDULED" | "MANUAL_RETRY";
export type EtlRunStatus = "SUCCESS" | "FAILED";

/** Daftar tabel operasional yang DIBACA ETL (teks tetap, bukan nilai data). */
export const ETL_SOURCES = [
  "Hospital",
  "Visit",
  "ClinicalOrder",
  "LaboratoryResult",
  "RadiologyResult",
  "SupportExamOrder",
  "BillingInvoice"
] as const;

export type EtlWindow = {
  /** Inklusif. */
  start: Date;
  /** Eksklusif. */
  end: Date;
  /** Tanggal bisnis @db.Date (00:00 UTC) — kunci fakta mart. */
  businessDate: Date;
  /** YYYY-MM-DD, dipakai dalam runKey idempoten. */
  key: string;
};

export type MartFactDraft = {
  hospitalId: string;
  businessDate: Date;
  groupCode: EtlGroup;
  metricCode: string;
  dimension: string;
  value: Prisma.Decimal;
  unit: EtlUnit;
};

/** Label tetap untuk metrik mart — deskripsi agregasi, BUKAN indikator final. */
export const METRIC_LABELS: Record<string, string> = {
  VISITS_TOTAL: "Jumlah kunjungan pada hari bisnis",
  VISITS_BY_JALUR: "Jumlah kunjungan per jalur (RAJAL/IGD/RANAP)",
  VISITS_CLOSED: "Jumlah kunjungan dengan penutupan eksplisit",
  CLINICAL_ORDERS_BY_TYPE: "Jumlah order bersama per tipe",
  RESULTS_APPROVED_LAB: "Jumlah hasil laboratorium berstatus APPROVED",
  RESULTS_APPROVED_RADIOLOGY: "Jumlah hasil radiologi berstatus APPROVED",
  RESULTS_APPROVED_SUPPORT: "Jumlah hasil penunjang lainnya berstatus APPROVED",
  INVOICES_TOTAL: "Jumlah tagihan aktif (BillingInvoice) pada hari bisnis kunjungan",
  INVOICE_AMOUNT_TOTAL: "Total nominal tagihan aktif (agregasi nyata)",
  PAID_INVOICES_COUNT: "Jumlah invoice berstatus PAID (jalur aktif F6)",
  PAID_AMOUNT_TOTAL: "Total nominal invoice berstatus PAID (agregasi nyata)"
};

/** [ASUMSI teknis] Hari bisnis = H-1 Asia/Jakarta; ETL tidak membaca jam lokal server. */
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function previousJakartaDay(now = new Date()): EtlWindow {
  const jakartaNow = new Date(now.getTime() + JAKARTA_OFFSET_MS);
  const midnightToday = new Date(jakartaNow);
  midnightToday.setUTCHours(0, 0, 0, 0);
  const midnightPrevious = new Date(midnightToday.getTime() - DAY_MS);

  const start = new Date(midnightPrevious.getTime() - JAKARTA_OFFSET_MS);
  const end = new Date(midnightToday.getTime() - JAKARTA_OFFSET_MS);
  const year = midnightPrevious.getUTCFullYear();
  const month = midnightPrevious.getUTCMonth();
  const day = midnightPrevious.getUTCDate();
  const businessDate = new Date(Date.UTC(year, month, day));
  return { start, end, businessDate, key: businessDate.toISOString().slice(0, 10) };
}

/** Validasi gagal = TIDAK ADA fakta yang ditulis (bukan data setengah). */
export class EtlValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Validasi ETL gagal (${issues.length} temuan)`);
    this.name = "EtlValidationError";
  }
}

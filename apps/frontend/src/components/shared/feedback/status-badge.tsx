/**
 * @file status-badge.tsx
 * @path apps/frontend/src/components/shared/feedback/status-badge.tsx
 * @description Badge status klinis/operasional dengan tone token dan label Bahasa Indonesia.
 * @see plan/sa_simrs_0008_audit_ui.md §5 D3 (badge status beda antar tabel log).
 *
 * Varian di atas `ui/badge.tsx` (KEEP) — bukan primitive baru.
 */

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_CLASS: Record<StatusTone, string> = {
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
  info: "border-info/30 bg-info/10 text-info",
  neutral: "border-border bg-muted text-muted-foreground"
};

const STATUS_TONE: Record<string, StatusTone> = {
  AKTIF: "success",
  ACTIVE: "success",
  APPROVED: "success",
  VERIFIED: "success",
  SELESAI: "success",
  SUCCESS: "success",
  PAID: "success",
  LUNAS: "success",
  TERSEDIA: "success",
  KOSONG: "success",
  PENDING: "warning",
  DRAFT: "warning",
  MENUNGGU: "warning",
  PROSES: "warning",
  WAITING: "warning",
  WARN: "warning",
  BATAL: "danger",
  CANCELLED: "danger",
  REJECTED: "danger",
  DITOLAK: "danger",
  FAILED: "danger",
  ERROR: "danger",
  TERISI: "danger",
  NON_AKTIF: "danger",
  INFO: "info",
  BARU: "info",
  NEW: "info",
  SCHEDULED: "info",
  CHECKED_IN: "info",
  IN_PROGRESS: "warning",
  COMPLETED: "success",
  CALLED: "info",
  IN_SERVICE: "warning",
  DONE: "success",
  UNPAID: "warning",
  OVERDUE: "danger",
  DISABLED: "danger",
  HEALTHY: "success",
  OK: "success",
  DEGRADED: "warning",
  DOWN: "danger",
  DITUTUP: "neutral",
  CLOSED: "neutral"
};

const STATUS_LABEL: Record<string, string> = {
  AKTIF: "Aktif",
  ACTIVE: "Aktif",
  APPROVED: "Disetujui",
  VERIFIED: "Terverifikasi",
  SELESAI: "Selesai",
  SUCCESS: "Berhasil",
  PAID: "Lunas",
  LUNAS: "Lunas",
  TERSEDIA: "Tersedia",
  KOSONG: "Kosong",
  PENDING: "Menunggu",
  DRAFT: "Draf",
  MENUNGGU: "Menunggu",
  PROSES: "Dalam proses",
  WAITING: "Menunggu",
  WARN: "Peringatan",
  BATAL: "Dibatalkan",
  CANCELLED: "Dibatalkan",
  REJECTED: "Ditolak",
  DITOLAK: "Ditolak",
  FAILED: "Gagal",
  ERROR: "Error",
  TERISI: "Terisi",
  NON_AKTIF: "Non-aktif",
  INFO: "Informasi",
  BARU: "Baru",
  NEW: "Baru",
  SCHEDULED: "Terjadwal",
  CHECKED_IN: "Sudah daftar",
  IN_PROGRESS: "Sedang berlangsung",
  COMPLETED: "Selesai",
  CALLED: "Dipanggil",
  IN_SERVICE: "Dilayani",
  DONE: "Selesai",
  UNPAID: "Belum lunas",
  OVERDUE: "Terlambat",
  DISABLED: "Dinonaktifkan",
  HEALTHY: "Sehat",
  OK: "Baik",
  DEGRADED: "Terdegradasi",
  DOWN: "Tidak tersedia",
  DITUTUP: "Ditutup",
  CLOSED: "Ditutup"
};

/** Tone dapat ditimpa feature layer bila status lokal punya arti berbeda. */
export function resolveStatusTone(status: string): StatusTone {
  return STATUS_TONE[status.toLocaleUpperCase("id-ID")] ?? "neutral";
}

/** Label status Bahasa Indonesia — dipakai pada tombol aksi dan teks ringkas. */
export function statusLabel(status: string): string {
  const key = status.toLocaleUpperCase("id-ID");
  return STATUS_LABEL[key] ?? status;
}

export function StatusBadge({
  status,
  label,
  tone,
  className
}: {
  status: string;
  label?: string;
  tone?: StatusTone;
  className?: string;
}) {
  const key = status.toLocaleUpperCase("id-ID");
  return (
    <Badge
      className={cn(TONE_CLASS[tone ?? resolveStatusTone(status)], className)}
      variant="outline"
    >
      {label ?? STATUS_LABEL[key] ?? status}
    </Badge>
  );
}

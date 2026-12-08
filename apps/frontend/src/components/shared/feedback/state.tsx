"use client";

/**
 * @file state.tsx
 * @path apps/frontend/src/components/shared/feedback/state.tsx
 * @description Feedback state — loading / kosong / error dengan label Bahasa Indonesia dan token tema.
 * @see plan/sa_simrs_0008_audit_ui.md §5 D5 (3 gaya skeleton) dan §7.2 (hardcode warna).
 *
 * Ini varian untuk halaman baru. `ui/state-block.tsx` KEEP untuk halaman lama (JANGAN dihapus).
 */

import { AlertTriangle, Loader2, SearchX } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const frame =
  "flex min-h-28 flex-col items-center justify-center gap-2 rounded-card bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground";

type StateProps = { className?: string };

export function LoadingState({
  label = "Memuat data…",
  className
}: StateProps & { label?: string }) {
  return (
    <div className={cn(frame, className)} role="status" aria-live="polite">
      <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  message = "Belum ada data",
  description,
  className
}: StateProps & { message?: string; description?: ReactNode }) {
  return (
    <div className={cn(frame, className)}>
      <SearchX className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="font-medium text-foreground">{message}</p>
      {description ? <p className="text-xs">{description}</p> : null}
    </div>
  );
}

export function ErrorState({
  message = "Data gagal dimuat.",
  onRetry,
  className,
  title = "Terjadi kesalahan"
}: StateProps & { message?: string; onRetry?: () => void; title?: string }) {
  return (
    <div
      className={cn(frame, "bg-destructive/5", className)}
      role="alert"
    >
      <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />
      <p className="font-medium text-destructive">{title}</p>
      <p className="max-w-md text-xs">{message}</p>
      {onRetry ? (
        <Button className="mt-1" size="sm" variant="outline" onClick={onRetry}>
          Coba lagi
        </Button>
      ) : null}
    </div>
  );
}

/** Skeleton tabel mengikuti jumlah kolom — menggantikan `animate-pulse bg-gray-200` legacy. */
export function TableSkeleton({
  rows = 5,
  columns = 5
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat tabel"
      className="space-y-2 rounded-card bg-card p-4 shadow-card"
      role="status"
    >
      <div className="flex gap-3">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton className="h-4 flex-1" key={`head-${index}`} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div className="flex gap-3 border-t border-border-subtle pt-2" key={`row-${index}`}>
          {Array.from({ length: columns }, (_, cell) => (
            <Skeleton className="h-5 flex-1" key={`cell-${index}-${cell}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

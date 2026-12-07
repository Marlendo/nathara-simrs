"use client";

/**
 * @file stat-card.tsx
 * @path apps/frontend/src/components/dashboard/stat-card.tsx
 * @description Kartu KPI premium — ekstraksi `DashboardOverview` ke satu kartu.
 * @see plan/sa_simrs_0008_audit_ui.md §5 D5 (skeleton 3 gaya) dan §7.2 (warna hardcode).
 *
 * Memakai token tema (`text-success`, `bg-warning/10`, …), BUKAN `text-emerald-600`
 * seperti komponen lama. Loading memakai `Skeleton` baku, bukan animasi ad-hoc.
 */

import type { KpiItem, KpiStatus } from "./types";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";


const VALUE_TONE: Record<KpiStatus, string> = {
  ok: "text-success",
  warn: "text-warning",
  error: "text-destructive",
  neutral: "text-foreground"
};

const ICON_TONE: Record<KpiStatus, string> = {
  ok: "bg-success/10 text-success",
  warn: "bg-warning/10 text-warning",
  error: "bg-destructive/10 text-destructive",
  neutral: "bg-primary/10 text-primary"
};

export function StatCard({ item }: { item: KpiItem }) {
  const Icon = item.icon;

  return (
    <Card
      className={cn(
        "group relative overflow-hidden rounded-card border-border/70 bg-card/80 shadow-card",
        "transition-[border-color,box-shadow,transform] duration-200 ease-standard",
        "hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-popover"
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-primary/60 via-primary/20 to-transparent"
      />
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {item.label}
            </p>
            <p
              className={cn(
                "text-2xl font-semibold tracking-tight tabular-nums",
                VALUE_TONE[item.status]
              )}
            >
              {item.value}
            </p>
          </div>
          <span
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-control",
              ICON_TONE[item.status]
            )}
          >
            <Icon className="size-5" aria-hidden="true" />
          </span>
        </div>
        {item.description ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function StatCardSkeleton() {
  return (
    <Card className="rounded-card border-border/70 bg-card/80 shadow-card">
      <CardContent className="space-y-3 p-5" role="status" aria-label="Memuat indikator">
        <div className="flex items-start justify-between gap-3">
          <div className="w-full space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-20" />
          </div>
          <Skeleton className="size-10 shrink-0 rounded-control" />
        </div>
        <Skeleton className="h-3 w-full" />
      </CardContent>
    </Card>
  );
}

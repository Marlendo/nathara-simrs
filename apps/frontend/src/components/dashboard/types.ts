/**
 * @file types.ts
 * @path apps/frontend/src/components/dashboard/types.ts
 * @description Kontrak data presentasional dashboard Nathara SIMRS (FASE 5).
 * @see plan/sa_simrs_0008_audit_ui.md §9 lapis `components/dashboard` (tipis di atas shared F4).
 *
 * NOL angka karangan: semua nilai di sini sudah diambil dari API existing oleh hook
 * `lib/dashboard/use-dashboard-data.ts`. Komponen hanya merender.
 */

import type { LucideIcon } from "lucide-react";

import type { StatusTone } from "@/components/shared/feedback";

export type KpiStatus = "ok" | "warn" | "error" | "neutral";

export type KpiItem = {
  id: string;
  label: string;
  value: string;
  description?: string;
  status: KpiStatus;
  icon: LucideIcon;
};

export type ChartPoint = {
  key: string;
  label: string;
  value: number;
  valueFormatted?: string;
};

export type ViewState = {
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
};

export type FeedItem = {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  status?: string;
  statusLabel?: string;
  tone?: StatusTone;
};

export type FeedView = ViewState & {
  items: FeedItem[];
  description?: string;
};

export type DashboardViewModel = {
  kpis: KpiItem[];
  kpisLoading: boolean;
  hospitalName?: string;
  generatedAtFormatted?: string;

  visitTrend: ViewState & { points: ChartPoint[] };
  queueDistribution: ViewState & { points: ChartPoint[] };
  billingDistribution: ViewState & { points: ChartPoint[] };

  appointments: FeedView;
  queues: FeedView;
  registrations: FeedView;
  staff: FeedView;
  activity: FeedView;
};

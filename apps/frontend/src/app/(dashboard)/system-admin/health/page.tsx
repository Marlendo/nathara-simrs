"use client";


/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/system-admin/health/page.tsx
 * @description Admin Sistem: status layanan infrastruktur.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  Activity,
  CheckCircle2,
  Database,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  XCircle
} from "lucide-react";

import { StatusBadge } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { getApiErrorMessage } from "@/lib/simrs-api";
import {
  getDetailedHealth,
  isServiceUp,
  mergeHealthIndicators,
  type HealthIndicatorStatus
} from "@/lib/health-api";
import { cn } from "@/lib/utils";

const SERVICE_META: Record<
  string,
  { label: string; description: string; icon: typeof Database }
> = {
  database: {
    label: "Database",
    description: "PostgreSQL — koneksi Prisma & query dasar",
    icon: Database
  },
  redis: {
    label: "Redis",
    description: "Cache, session, dan antrian background",
    icon: Server
  },
  minio: {
    label: "MinIO",
    description: "Penyimpanan objek (backup, berkas, dokumen)",
    icon: HardDrive
  }
};

function formatCheckedAt(date: Date): string {
  return format(date, "dd MMM yyyy, HH:mm:ss", { locale: idLocale });
}

function ServiceCard({
  serviceKey,
  status
}: {
  serviceKey: string;
  status: HealthIndicatorStatus | undefined;
}) {
  const meta = SERVICE_META[serviceKey] ?? {
    label: serviceKey,
    description: "Layanan infrastruktur",
    icon: Activity
  };
  const Icon = meta.icon;
  const up = isServiceUp(status);
  const errorDetail =
    status?.error && typeof status.error === "object"
      ? JSON.stringify(status.error)
      : typeof status?.error === "string"
        ? status.error
        : null;

  return (
    <Card className={cn(!up && "border-destructive/30 bg-destructive/5")}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-lg",
                up ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
              )}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base">{meta.label}</CardTitle>
              <CardDescription className="mt-0.5">{meta.description}</CardDescription>
            </div>
          </div>
          <StatusBadge status={up ? "HEALTHY" : "DOWN"} label={up ? "Online" : "Offline"} />
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex items-center gap-2">
          {up ? (
            <CheckCircle2 className="h-4 w-4 text-success" />
          ) : (
            <XCircle className="h-4 w-4 text-destructive" />
          )}
          <span className={up ? "text-success" : "text-destructive"}>
            {up ? "Respons normal" : "Tidak dapat dijangkau"}
          </span>
        </div>
        {errorDetail && (
          <p className="rounded-control border border-destructive/30 bg-card p-2 text-xs text-destructive">
            {errorDetail}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function SystemHealthPage() {
  const health = useQuery({
    queryKey: ["health-detailed"],
    queryFn: getDetailedHealth,
    refetchInterval: 30_000
  });

  if (health.isLoading) {
    return <LoadingState label="Memuat status layanan..." />;
  }

  if (health.isError || !health.data) {
    return (
      <div className="space-y-4">
        <PageHeader
          description="Status koneksi layanan infrastruktur SIMRS."
          title="Pemeriksaan Kesehatan Sistem"
        />
        <ErrorState message={getApiErrorMessage(health.error)} />
      </div>
    );
  }

  const services = mergeHealthIndicators(health.data);
  const serviceKeys = Object.keys(SERVICE_META).filter((key) => key in services);
  const allKeys = serviceKeys.length > 0 ? serviceKeys : Object.keys(services);
  const upCount = allKeys.filter((key) => isServiceUp(services[key])).length;
  const allUp = allKeys.length > 0 && upCount === allKeys.length;
  const anyDown = upCount < allKeys.length;
  const checkedAt = health.dataUpdatedAt ? new Date(health.dataUpdatedAt) : new Date();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          description="Status koneksi layanan infrastruktur. Data diperbarui otomatis setiap 30 detik."
          title="Pemeriksaan Kesehatan Sistem"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={health.isFetching}
          onClick={() => void health.refetch()}
        >
          {health.isFetching ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Perbarui
        </Button>
      </div>

      <Card
        className={cn(
          allUp && "border-success/30 bg-success/5",
          anyDown && "border-destructive/30 bg-destructive/5"
        )}
      >
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-12 w-12 items-center justify-center rounded-full",
                allUp ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
              )}
            >
              {allUp ? <CheckCircle2 className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}
            </div>
            <div>
              <p className="font-semibold">
                {allUp ? "Semua layanan beroperasi normal" : "Ada layanan yang bermasalah"}
              </p>
              <p className="text-sm text-muted-foreground">
                {upCount} dari {allKeys.length} layanan online
              </p>
            </div>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            <p>Terakhir diperiksa</p>
            <p className="font-medium text-foreground">{formatCheckedAt(checkedAt)}</p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {allKeys.map((key) => (
          <ServiceCard key={key} serviceKey={key} status={services[key]} />
        ))}
      </div>

      {health.data.status && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Status keseluruhan API:</span>
          <StatusBadge
            label={health.data.status === "ok" ? "Baik" : "Gagal"}
            status={health.data.status === "ok" ? "OK" : "ERROR"}
          />
        </div>
      )}
    </div>
  );
}

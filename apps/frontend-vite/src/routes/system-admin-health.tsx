/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/system-admin/health/page.tsx
 * @description Admin Sistem: status layanan infrastruktur.
 * @see plan/sa_simrs_0031_health_page.md §8b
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
  isServiceConfigured,
  isServiceDown,
  isServiceUp,
  mergeHealthIndicators,
  resolveServiceKeys,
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
    description: "Cache, session, dan antrian background (opsional)",
    icon: Server
  },
  r2: {
    label: "R2 (Penyimpanan Objek)",
    description: "Cloudflare R2 — bucket nathara-simrs (backup, berkas, dokumen)",
    icon: HardDrive
  }
};

const SERVICE_META_KEYS = Object.keys(SERVICE_META);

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
  const down = isServiceDown(status);
  const notConfigured = status?.status === "not-configured";

  return (
    <Card className={cn(down && "bg-destructive/5")}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-lg",
                up && "bg-success/10 text-success",
                down && "bg-destructive/10 text-destructive",
                notConfigured && "bg-muted/60 text-muted-foreground"
              )}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base">{meta.label}</CardTitle>
              <CardDescription className="mt-0.5">{meta.description}</CardDescription>
            </div>
          </div>
          {notConfigured ? (
            <StatusBadge status="NOT_CONFIGURED" label="Tidak dikonfigurasi" tone="neutral" />
          ) : (
            <StatusBadge status={up ? "HEALTHY" : "DOWN"} label={up ? "Online" : "Offline"} />
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex items-center gap-2">
          {up ? (
            <CheckCircle2 className="h-4 w-4 text-success" />
          ) : down ? (
            <XCircle className="h-4 w-4 text-destructive" />
          ) : (
            <Activity className="h-4 w-4 text-muted-foreground" />
          )}
          <span
            className={cn(
              up && "text-success",
              down && "text-destructive",
              notConfigured && "text-muted-foreground"
            )}
          >
            {up
              ? "Respons normal"
              : down
                ? "Tidak dapat dijangkau"
                : "Layanan opsional tidak dikonfigurasi"}
          </span>
        </div>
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

  const services = health.data ? mergeHealthIndicators(health.data) : {};
  const allKeys = resolveServiceKeys(services, SERVICE_META_KEYS);

  if (health.isError || !health.data || allKeys.length === 0) {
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

  // Redis not-configured tidak dihitung sebagai layanan online maupun down.
  const configuredKeys = allKeys.filter((key) => isServiceConfigured(services[key]));
  const upCount = configuredKeys.filter((key) => isServiceUp(services[key])).length;
  const anyDown = configuredKeys.some((key) => isServiceDown(services[key]));
  const allUp = configuredKeys.length > 0 && upCount === configuredKeys.length;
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

      <Card className={cn(allUp && "bg-success/5", anyDown && "bg-destructive/5")}>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-12 w-12 items-center justify-center rounded-full",
                allUp
                  ? "bg-success/10 text-success"
                  : anyDown
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted/60 text-muted-foreground"
              )}
            >
              {allUp ? (
                <CheckCircle2 className="h-6 w-6" />
              ) : anyDown ? (
                <XCircle className="h-6 w-6" />
              ) : (
                <Activity className="h-6 w-6" />
              )}
            </div>
            <div>
              <p className="font-semibold">
                {allUp
                  ? "Semua layanan beroperasi normal"
                  : anyDown
                    ? "Ada layanan yang bermasalah"
                    : "Belum ada layanan terkonfigurasi"}
              </p>
              <p className="text-sm text-muted-foreground">
                {upCount} dari {configuredKeys.length} layanan online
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

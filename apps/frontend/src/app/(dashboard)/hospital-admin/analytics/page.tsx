"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/analytics/page.tsx
 * @description [F8 / AC-2..4] Dashboard 4 kelompok + analitik keputusan + status PACS.
 * Angka HANYA agregasi nyata dari data mart; indikator final DITAHAN pemilik;
 * PACS DITAHAN (kolom file generik, BUKAN PACS). Mart gagal = error eksplisit.
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import { useQuery } from "@tanstack/react-query";
import { BarChart3, Activity, ShieldCheck, Wallet } from "lucide-react";

import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/feedback";
import {
  getApiErrorMessage,
  getF8Dashboard,
  getF8Decision,
  getF8PacsStatus
} from "@/lib/f8-api";

const GROUP_ICONS: Record<string, typeof Activity> = {
  PELAYANAN: Activity,
  KEUANGAN: Wallet,
  MUTU: ShieldCheck,
  ANALITIK: BarChart3
};

export default function AnalyticsPage() {
  const dashboard = useQuery({ queryKey: ["f8-dashboard"], queryFn: () => getF8Dashboard(), retry: false });
  const decision = useQuery({ queryKey: ["f8-decision"], queryFn: () => getF8Decision(), retry: false });
  const pacs = useQuery({ queryKey: ["f8-pacs"], queryFn: getF8PacsStatus, retry: false });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Analitik & Keputusan — Nathara SIMRS"
        description="Dashboard Pelayanan • Keuangan • Mutu • Analitik dari data mart. Indikator final ditetapkan pemilik dokumen; PACS ditahan."
      />

      {dashboard.isLoading || decision.isLoading || pacs.isLoading ? (
        <LoadingState label="Memuat data mart Nathara SIMRS..." />
      ) : dashboard.isError || decision.isError || pacs.isError ? (
        <>
          <ErrorState
            message={getApiErrorMessage(dashboard.error ?? decision.error ?? pacs.error)}
            onRetry={() => {
              void dashboard.refetch();
              void decision.refetch();
              void pacs.refetch();
            }}
          />
          <p className="text-xs text-muted-foreground">
            Sumber angka = data mart ETL. TIDAK ada fallback ke data operasional saat mart tidak tersedia.
          </p>
        </>
      ) : dashboard.data && decision.data && pacs.data ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart3 className="size-4" /> Sumber Data Mart
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">{dashboard.data.mart.note}</p>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">Tanggal bisnis: {dashboard.data.mart.businessDate}</Badge>
                <Badge variant="outline">Run: {dashboard.data.mart.runKey}</Badge>
                <Badge variant="success">{dashboard.data.mart.status}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{dashboard.data.sourcePolicy}</p>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {(dashboard.data.groups ?? []).map((group) => {
              const Icon = GROUP_ICONS[group.code] ?? BarChart3;
              return (
                <Card key={group.code}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Icon className="size-4" /> {group.code}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <Badge variant={group.status === "TERSEDIA" ? "success" : "warning"}>{group.status}</Badge>
                    <p className="text-xs text-muted-foreground">{group.note}</p>
                    {group.metrics.length === 0 ? (
                      <EmptyState message="Belum ada fakta mart untuk kelompok ini." />
                    ) : (
                      <ul className="space-y-1">
                        {(group.metrics ?? []).map((metric) => (
                          <li key={`${metric.metricCode}-${metric.dimension}`} className="flex justify-between gap-2">
                            <span className="text-muted-foreground">
                              {metric.label}
                              {metric.dimension !== "ALL" ? ` (${metric.dimension})` : ""}
                            </span>
                            <span className="font-medium">{metric.valueFormatted ?? metric.value}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Paket Indikator Manajemen</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Badge variant={decision.data.packages[0]?.status === "DITAHAN_PEMILIK" ? "warning" : "outline"}>
                {decision.data.packages[0]?.status}
              </Badge>
              <p className="text-xs text-muted-foreground">{decision.data.framework.consumer}</p>
              {(decision.data.packages ?? []).map((item) => (
                <div key={item.code} className="rounded-control bg-muted/50 px-3 py-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{item.code}</span>
                    <span className="text-xs text-muted-foreground">{item.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>
                  {item.indicators.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {(item.indicators ?? []).map((indicator) => (
                        <li key={indicator.id} className="text-xs">
                          {indicator.name} <span className="text-muted-foreground">({indicator.code})</span> — nilai DITAHAN
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
              <p className="text-xs text-muted-foreground">{decision.data.supportingNote}</p>
              <div className="flex flex-wrap gap-2">
                {(decision.data.supportingFacts ?? []).map((fact) => (
                  <Badge key={`${fact.groupCode}-${fact.metricCode}-${fact.dimension}`} variant="outline">
                    {fact.label}
                    {fact.dimension !== "ALL" ? ` (${fact.dimension})` : ""}: {fact.valueFormatted ?? fact.value}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4" /> Status PACS
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Badge variant={pacs.data.integrated ? "success" : "warning"}>{pacs.data.status}</Badge>
              <p className="font-medium">{pacs.data.claim}</p>
              <p className="text-xs text-muted-foreground">{pacs.data.existingCapability}</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(pacs.data.spec).map(([key, value]) => (
                  <Badge key={key} variant="outline">
                    {key}: {value}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

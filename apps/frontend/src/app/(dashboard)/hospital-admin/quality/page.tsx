"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/quality/page.tsx
 * @description [F7 / AC-2] Dashboard Mutu — kerangka + indikator yang DITETAPKAN pemilik.
 * Bila belum ada indikator aktif → pesan eksplisit "belum ditetapkan pemilik dokumen",
 * TANPA angka karangan. Angka operasional F1–F6 ditampilkan terpisah dan diberi label
 * jelas sebagai data pelayanan/keuangan, BUKAN indikator mutu.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7 · pm_simrs_0009 tahap 13
 */

import { useQuery } from "@tanstack/react-query";
import { Activity, ClipboardList } from "lucide-react";

import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/feedback";
import { getApiErrorMessage, getQualityDashboard } from "@/lib/f7-api";

export default function QualityDashboardPage() {
  const query = useQuery({ queryKey: ["f7-quality"], queryFn: getQualityDashboard });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboard Mutu"
        description="Kerangka indikator mutu — hanya menampilkan indikator yang ditetapkan pemilik/komite mutu."
      />

      {query.isLoading ? (
        <LoadingState label="Memuat kerangka mutu..." />
      ) : query.isError ? (
        <ErrorState message={getApiErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : query.data ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="size-4" /> Kerangka Dashboard
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(query.data.framework.groups ?? []).map((group) => (
                  <Badge key={group} variant={group === query.data.framework.currentGroup ? "default" : "outline"}>
                    {group}
                  </Badge>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">{query.data.framework.indicatorRule}</p>
              <p className="text-xs text-muted-foreground">
                Sumber: {query.data.framework.source} · {query.data.framework.dependencies.etlDataMart} ·{" "}
                {query.data.framework.dependencies.analyticsDecision}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="size-4" /> Indikator Mutu
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm">{query.data.message}</p>
              <Badge variant={query.data.approvedCount > 0 ? "success" : "warning"}>{query.data.status}</Badge>
              {query.data.indicators.length === 0 ? (
                <EmptyState message="Belum ada indikator mutu yang ditetapkan pemilik dokumen — tidak ada angka yang ditampilkan." />
              ) : (
                <ul className="space-y-2">
                  {(query.data.indicators ?? []).map((indicator) => (
                    <li key={indicator.id} className="rounded-control bg-muted/50 px-3 py-2 text-sm">
                      <span className="font-medium">{indicator.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{indicator.code}</span>
                      {indicator.definition ? (
                        <p className="mt-1 text-xs text-muted-foreground">{indicator.definition}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ringkasan Pelayanan</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-xs text-muted-foreground">{query.data.serviceSummary.note}</p>
                <div className="flex justify-between"><span>Kunjungan</span><Badge variant="outline">{query.data.serviceSummary.visits}</Badge></div>
                {(query.data.serviceSummary.visitsByJalur ?? []).map((row) => (
                  <div key={row.jalur} className="flex justify-between">
                    <span>Jalur {row.jalur}</span><Badge variant="outline">{row.count}</Badge>
                  </div>
                ))}
                {(query.data.serviceSummary.clinicalOrdersByType ?? []).map((row) => (
                  <div key={row.type} className="flex justify-between">
                    <span>Order {row.type}</span><Badge variant="outline">{row.count}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ringkasan Keuangan</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-xs text-muted-foreground">{query.data.financialSummary.note}</p>
                <div className="flex justify-between"><span>Jumlah tagihan</span><Badge variant="outline">{query.data.financialSummary.invoices}</Badge></div>
                <div className="flex justify-between"><span>Total tagihan</span><Badge variant="outline">{query.data.financialSummary.total}</Badge></div>
                <div className="flex justify-between"><span>Sudah dibayar</span><Badge variant="outline">{query.data.financialSummary.paid}</Badge></div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

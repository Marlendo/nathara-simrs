"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/etl/page.tsx
 * @description [F8 / AC-1] Observabilitas ETL + retry H-1 idempoten. Jadwal, sumber,
 * baris, gagal dan durasi ditampilkan apa adanya dari catatan run (bukan karangan).
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database } from "lucide-react";

import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/feedback";
import { getApiErrorMessage, getEtlStatus, listEtlRuns, triggerEtlRun } from "@/lib/f8-api";

export default function EtlPage() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["f8-etl-status"], queryFn: getEtlStatus, retry: false });
  const runs = useQuery({ queryKey: ["f8-etl-runs"], queryFn: () => listEtlRuns(), retry: false });
  const retry = useMutation({
    mutationFn: triggerEtlRun,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["f8-etl-runs"] });
      void queryClient.invalidateQueries({ queryKey: ["f8-etl-status"] });
      void queryClient.invalidateQueries({ queryKey: ["f8-dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["f8-decision"] });
    }
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="ETL / Data Mart — Nathara SIMRS"
        description="Ekstrak operasional → validasi → data mart. Retry hanya untuk jendela H-1 yang sama; backfill historis butuh persetujuan."
      />

      {status.isLoading || runs.isLoading ? (
        <LoadingState label="Memuat catatan ETL..." />
      ) : status.isError || runs.isError ? (
        <ErrorState
          message={getApiErrorMessage(status.error ?? runs.error)}
          onRetry={() => {
            void status.refetch();
            void runs.refetch();
          }}
        />
      ) : status.data && runs.data ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4" /> Jadwal & Run Terakhir
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">{status.data.schedule.window}</p>
              <p className="text-xs text-muted-foreground">
                Ekspresi: {status.data.schedule.expression} · Zona: {status.data.schedule.timeZone}
              </p>
              {status.data.latest ? (
                <div className="flex flex-wrap gap-2">
                  <Badge variant={status.data.latest.status === "SUCCESS" ? "success" : "warning"}>
                    {status.data.latest.status}
                  </Badge>
                  <Badge variant="outline">{status.data.latest.runKey}</Badge>
                  <Badge variant="outline">Sumber: {status.data.latest.sourceRows} baris</Badge>
                  <Badge variant="outline">Mart: {status.data.latest.writtenRows} fakta</Badge>
                  <Badge variant="outline">Gagal: {status.data.latest.failedRows}</Badge>
                  <Badge variant="outline">Durasi: {status.data.latest.durationMs} ms</Badge>
                </div>
              ) : (
                <EmptyState message="Belum ada eksekusi ETL — jadwal harian berjalan otomatis." />
              )}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>
                  {retry.isPending ? "Menjalankan..." : "Retry H-1"}
                </Button>
                <span className="text-xs text-muted-foreground">{status.data.schedule.retry}</span>
              </div>
              {retry.isError ? (
                <p className="text-xs text-destructive">{getApiErrorMessage(retry.error)}</p>
              ) : null}
              {retry.data ? (
                <p className="text-xs text-muted-foreground">
                  Run {retry.data.runKey}: {retry.data.status} — gagal {retry.data.failedRows} (idempoten).
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Riwayat Run</CardTitle>
            </CardHeader>
            <CardContent>
              {runs.data.length === 0 ? (
                <EmptyState message="Belum ada catatan run." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border-subtle text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-3">Run</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Sumber</th>
                        <th className="py-2 pr-3">Fakta</th>
                        <th className="py-2 pr-3">Gagal</th>
                        <th className="py-2 pr-3">Durasi</th>
                        <th className="py-2 pr-3">Mulai</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(runs.data ?? []).map((run) => (
                        <tr key={run.id} className="border-b border-border-subtle last:border-0">
                          <td className="py-2 pr-3">
                            <span>{run.runKey}</span>
                            <span className="ml-2 text-xs text-muted-foreground">#{run.attempt}</span>
                          </td>
                          <td className="py-2 pr-3">
                            <Badge variant={run.status === "SUCCESS" ? "success" : "warning"}>{run.status}</Badge>
                          </td>
                          <td className="py-2 pr-3">{run.sourceRows}</td>
                          <td className="py-2 pr-3">{run.writtenRows}</td>
                          <td className="py-2 pr-3">{run.failedRows}</td>
                          <td className="py-2 pr-3">{run.durationMs} ms</td>
                          <td className="py-2 pr-3 text-xs text-muted-foreground">
                            {new Date(run.startedAt).toLocaleString("id-ID")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

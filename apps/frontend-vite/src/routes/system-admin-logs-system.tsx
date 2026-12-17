/**
 * @file system-admin-logs-system.tsx — DEV-SIMRS-0023
 * @description /system-admin/logs/system — mengikat API + tabel system log yang
 *   SUDAH ADA (`system-logs-api.ts`, `system-log-table.tsx`) ke route yang previously
 *   hanya ada di sidebar. TANPA fitur baru, TANPA query/endpoint baru.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { PageContainer, PageHeader } from "@/components/shared";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { SystemLogTable } from "@/components/system-logs/system-log-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getApiErrorMessage } from "@/lib/simrs-api";
import { getSystemLogStats, listSystemLogs } from "@/lib/system-logs-api";

export default function SystemAdminLogsSystemPage() {
  const queryClient = useQueryClient();
  const logs = useQuery({
    queryKey: ["system-logs"],
    queryFn: () => listSystemLogs({ page: 1, limit: 50 })
  });
  const stats = useQuery({ queryKey: ["system-log-stats"], queryFn: getSystemLogStats });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["system-logs"] });
    void queryClient.invalidateQueries({ queryKey: ["system-log-stats"] });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Log Sistem"
        description="Log operasional backend Nathara SIMRS (50 entri terbaru)."
        action={
          <Button
            variant="outline"
            disabled={logs.isFetching || stats.isFetching}
            onClick={refresh}
          >
            <RefreshCw className="size-4" />
            Muat ulang
          </Button>
        }
      />
      {stats.data ? (
        <p className="text-sm text-muted-foreground">
          Total {stats.data.total} entri · {stats.data.errors} error · {stats.data.warnings} peringatan
          ({stats.data.period})
        </p>
      ) : null}
      <Card className="shadow-card">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle className="text-base">Riwayat log sistem</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {logs.isLoading ? (
            <LoadingState label="Memuat log sistem…" />
          ) : logs.isError || !logs.data ? (
            <ErrorState message={getApiErrorMessage(logs.error)} />
          ) : logs.data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada log sistem.</p>
          ) : (
            <SystemLogTable logs={logs.data.data} />
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

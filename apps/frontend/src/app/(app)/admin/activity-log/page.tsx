'use client';

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/admin/activity-log/page.tsx
 * @description Log aktivitas audit — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D3/D4/D5.
 *
 * Filter API, query key, dan ekspor TIDAK diubah.
 */

import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { AuditAction, AuditModule, AuditStatus } from '@prisma/client';

import { PageContainer, PageHeader } from '@/components/shared';
import { TableSkeleton, toast } from '@/components/shared/feedback';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuditStatsSection } from '@/components/audit/stat-card';
import { AuditFilters } from '@/components/audit/audit-filters';
import { AuditLogTable } from '@/components/audit/audit-table';
import { AuditPagination } from '@/components/audit/audit-pagination';
import { EmptyAuditState } from '@/components/audit/audit-skeleton';
import { auditApi } from '@/lib/audit-api';
import { queryRetryDelay, shouldRetryQuery } from '@/lib/query-retry';

export default function ActivityLogPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  // Debounce ketikan sebelum masuk query key — cegah auto-fetch tiap karakter (429).
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedAction, setSelectedAction] = useState<AuditAction>();
  const [selectedModule, setSelectedModule] = useState<AuditModule>();
  const [selectedStatus, setSelectedStatus] = useState<AuditStatus>();
  const [startDate, setStartDate] = useState<Date>();
  const [endDate, setEndDate] = useState<Date>();
  const [isExporting, setIsExporting] = useState(false);

  const { data: logsData, isLoading: isLoadingLogs } = useQuery({
    queryKey: [
      'audit-logs',
      page,
      search,
      selectedAction,
      selectedModule,
      selectedStatus,
      startDate,
      endDate,
    ],
    queryFn: () =>
      auditApi.getLogs(
        page,
        20,
        search,
        selectedAction,
        selectedModule,
        selectedStatus,
        undefined,
        startDate,
        endDate,
      ),
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay,
  });

  const { data: statsData, isLoading: isLoadingStats } = useQuery({
    queryKey: ['audit-stats'],
    queryFn: () => auditApi.getStats(),
    refetchInterval: 30000,
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    void queryClient.invalidateQueries({ queryKey: ['audit-stats'] });
    toast.success('Data berhasil diperbarui');
  }, [queryClient]);

  const handleExportExcel = async () => {
    try {
      setIsExporting(true);
      await auditApi.exportExcel(selectedAction, selectedModule, selectedStatus, startDate, endDate);
      toast.success('Berkas Excel berhasil diunduh');
    } catch {
      toast.error('Gagal mengunduh berkas Excel');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPDF = async () => {
    try {
      setIsExporting(true);
      await auditApi.exportPDF(selectedAction, selectedModule, selectedStatus, startDate, endDate);
      toast.success('Berkas PDF berhasil diunduh');
    } catch {
      toast.error('Gagal mengunduh berkas PDF');
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [search, selectedAction, selectedModule, selectedStatus, startDate, endDate]);

  return (
    <PageContainer>
      <PageHeader
        title="Log Aktivitas"
        description="Pantau aktivitas penting di seluruh sistem rumah sakit."
        action={
          <Button disabled={isLoadingLogs || isLoadingStats} onClick={handleRefresh} variant="outline">
            <RefreshCw className="size-4" />
            Muat ulang
          </Button>
        }
      />

      {isLoadingStats ? <TableSkeleton columns={4} rows={1} /> : <AuditStatsSection stats={statsData} />}

      <Card className="shadow-card">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle className="text-base">Filter & pencarian</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <AuditFilters
            isExporting={isExporting}
            onActionChange={setSelectedAction}
            onDateRangeChange={(start, end) => {
              setStartDate(start);
              setEndDate(end);
            }}
            onExportExcel={handleExportExcel}
            onExportPDF={handleExportPDF}
            onModuleChange={setSelectedModule}
            onSearchChange={setSearchInput}
            onStatusChange={setSelectedStatus}
          />
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle className="text-base">Riwayat aktivitas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          {isLoadingLogs ? (
            <AuditLogTable isLoading logs={[]} />
          ) : logsData?.data && logsData.data.length > 0 ? (
            <>
              <AuditLogTable isLoading={false} logs={logsData.data} />
              <AuditPagination
                limit={logsData.pagination.limit}
                onPageChange={setPage}
                page={page}
                total={logsData.pagination.total}
                totalPages={logsData.pagination.totalPages}
              />
            </>
          ) : (
            <EmptyAuditState />
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

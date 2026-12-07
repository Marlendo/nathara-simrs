'use client';

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/admin/backup/page.tsx
 * @description Backup database — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5.
 *
 * Endpoint backup, query key, dan alur restore TIDAK diubah.
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2, RotateCcw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';

import { PageContainer, PageHeader } from '@/components/shared';
import { DataTable } from '@/components/shared/data-table';
import type { DataTableColumn } from '@/components/shared/data-table';
import { ConfirmDialog, ErrorState, LoadingState, StatusBadge, toast } from '@/components/shared/feedback';
import { FormSection } from '@/components/shared/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createBackup,
  listBackups,
  restoreBackup,
  downloadBackup,
  deleteBackup,
  downloadBackupFile,
  type DatabaseBackup
} from '@/lib/backup-api';
import { getApiErrorMessage } from '@/lib/simrs-api';

export default function BackupPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [description, setDescription] = useState('');
  const [pendingAction, setPendingAction] = useState<{ type: 'restore' | 'delete'; id: string } | null>(null);

  const backups = useQuery({
    queryKey: ['backups', page],
    queryFn: () => listBackups(page, 20)
  });

  const createMutation = useMutation({
    mutationFn: () => createBackup(description),
    onSuccess: () => {
      toast.success('Backup berhasil dibuat');
      setDescription('');
      void queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error));
    }
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => restoreBackup(id),
    onSuccess: () => {
      toast.success('Database berhasil dipulihkan dari backup');
      setPendingAction(null);
      void queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteBackup(id),
    onSuccess: () => {
      toast.success('Backup berhasil dihapus');
      setPendingAction(null);
      void queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error));
    }
  });

  const downloadMutation = useMutation({
    mutationFn: async (id: string) => {
      const backup = backups.data?.data?.find((item) => item.id === id);
      if (!backup) throw new Error('Backup tidak ditemukan');

      const blob = await downloadBackup(id);
      downloadBackupFile(blob, backup.filename);
    },
    onSuccess: () => {
      toast.success('Backup berhasil diunduh');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error));
    }
  });

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 byte';
    const k = 1024;
    const sizes = ['byte', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${Math.round((bytes / Math.pow(k, i)) * 100) / 100} ${sizes[i]}`;
  };

  const columns: DataTableColumn<DatabaseBackup>[] = [
    {
      id: 'filename',
      header: 'Nama berkas',
      sortable: true,
      cell: (row) => <span className="font-mono text-xs">{row.filename}</span>
    },
    {
      id: 'size',
      header: 'Ukuran',
      align: 'right',
      value: (row) => row.size,
      cell: (row) => formatSize(row.size)
    },
    { id: 'description', header: 'Deskripsi', value: (row) => row.description ?? '', cell: (row) => row.description || '-' },
    { id: 'createdBy', header: 'Dibuat oleh', value: (row) => row.createdBy?.name ?? '', cell: (row) => row.createdBy?.name || 'Sistem' },
    {
      id: 'createdAt',
      header: 'Waktu',
      sortable: true,
      value: (row) => row.createdAt,
      cell: (row) => formatDistanceToNow(new Date(row.createdAt), { addSuffix: true, locale: idLocale })
    },
    { id: 'status', header: 'Status', sortable: true, value: (row) => row.status, cell: (row) => <StatusBadge status={row.status} /> }
  ];

  return (
    <PageContainer>
      <PageHeader title="Backup Database" description="Kelola backup database dan pemulihan data." />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Buat backup baru</CardTitle>
          <CardDescription>Ambil snapshot database terkini.</CardDescription>
        </CardHeader>
        <CardContent>
          <FormSection title="Keterangan backup" columns={1}>
            <div className="space-y-1.5">
              <Label htmlFor="backup-description">Deskripsi (opsional)</Label>
              <Input
                id="backup-description"
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Misalnya: backup mingguan atau sebelum pembaruan"
                value={description}
              />
            </div>
          </FormSection>
          <div className="mt-6">
            <Button
              className="w-full sm:w-auto"
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Membuat backup…' : 'Buat backup sekarang'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar backup</CardTitle>
          <CardDescription>Total: {backups.data?.meta?.total ?? 0} backup</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {backups.isLoading ? <LoadingState label="Memuat daftar backup…" /> : null}
          {backups.isError ? (
            <ErrorState
              message={getApiErrorMessage(backups.error)}
              onRetry={() => { void backups.refetch(); }}
            />
          ) : null}

          {!backups.isLoading && !backups.isError ? (
            <DataTable
              columns={columns}
              data={backups.data?.data ?? []}
              emptyMessage="Belum ada backup. Buat backup pertama Anda sekarang."
              getRowId={(row) => row.id}
              loading={false}
              pageSize={20}
              rowActions={(row) => (
                <div className="flex justify-end gap-2">
                  <Button
                    aria-label="Unduh backup"
                    disabled={downloadMutation.isPending}
                    onClick={() => downloadMutation.mutate(row.id)}
                    size="sm"
                    title="Unduh backup"
                    variant="ghost"
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button
                    disabled={restoreMutation.isPending}
                    onClick={() => setPendingAction({ type: 'restore', id: row.id })}
                    size="sm"
                    title="Pulihkan dari backup"
                    variant="outline"
                  >
                    <RotateCcw className="size-4" />
                    Pulihkan
                  </Button>
                  <Button
                    aria-label="Hapus backup"
                    disabled={deleteMutation.isPending}
                    onClick={() => setPendingAction({ type: 'delete', id: row.id })}
                    size="sm"
                    title="Hapus backup"
                    variant="ghost"
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              )}
              searchable={false}
            />
          ) : null}

          {(backups.data?.meta?.totalPages ?? 0) > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm text-muted-foreground">
                Halaman {page} dari {backups.data?.meta?.totalPages ?? 1}
              </div>
              <div className="flex gap-2">
                <Button
                  disabled={page === 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  size="sm"
                  variant="outline"
                >
                  Sebelumnya
                </Button>
                <Button
                  disabled={page === (backups.data?.meta?.totalPages ?? 1)}
                  onClick={() => setPage((current) => Math.min(backups.data?.meta.totalPages ?? 1, current + 1))}
                  size="sm"
                  variant="outline"
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-info/30 bg-info/5">
        <CardHeader>
          <CardTitle className="text-base text-info">Informasi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-foreground/80">
          <p><strong>Backup:</strong> membuat snapshot database lengkap untuk pemulihan saat terjadi masalah.</p>
          <p><strong>Pemulihan:</strong> mengembalikan database ke kondisi sebelumnya dari backup tersimpan.</p>
          <p><strong>Rekomendasi:</strong> buat backup berkala, terutama sebelum pembaruan atau perubahan besar.</p>
        </CardContent>
      </Card>

      <ConfirmDialog
        confirmLabel={pendingAction?.type === 'restore' ? 'Pulihkan' : 'Hapus'}
        description={
          pendingAction?.type === 'restore'
            ? 'Data database saat ini akan diganti dengan backup ini. Tindakan tidak dapat dibatalkan.'
            : 'Backup akan dihapus secara permanen. Tindakan tidak dapat dibatalkan.'
        }
        destructive
        loading={restoreMutation.isPending || deleteMutation.isPending}
        onConfirm={() => {
          if (!pendingAction) return;
          if (pendingAction.type === 'restore') restoreMutation.mutate(pendingAction.id);
          else deleteMutation.mutate(pendingAction.id);
        }}
        onOpenChange={(open) => { if (!open) setPendingAction(null); }}
        open={Boolean(pendingAction)}
        title={pendingAction?.type === 'restore' ? 'Konfirmasi pemulihan database' : 'Konfirmasi hapus backup'}
      />
    </PageContainer>
  );
}

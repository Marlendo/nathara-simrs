/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/patients/page.tsx
 * @description Master data pasien — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/lib/navigation";
import { useMemo, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ConfirmDialog, toast } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deletePatient, getApiErrorMessage, listPatients } from "@/lib/simrs-api";
import type { Patient } from "@/lib/types";

export default function PatientsListPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Patient | null>(null);

  const queryKey = useMemo(() => ["patients", { q }], [q]);
  const patients = useQuery({
    queryKey,
    queryFn: () => listPatients({ page: 1, limit: 20, q: q || undefined })
  });

  const del = useMutation({
    mutationFn: async (id: string) => deletePatient(id),
    onSuccess: () => {
      toast.success("Pasien berhasil dihapus");
      setPendingDelete(null);
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["patients"] });
    }
  });

  const columns = useMemo<DataTableColumn<Patient>[]>(
    () => [
      {
        id: "mrn",
        header: "No. RM",
        sortable: true,
        cell: (row) => <span className="font-mono text-xs">{row.mrn}</span>
      },
      { id: "name", header: "Nama", sortable: true, cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "phone", header: "Telepon", cell: (row) => row.phone ?? "-" },
      {
        id: "updatedAt",
        header: "Diperbarui",
        sortable: true,
        value: (row) => row.updatedAt,
        cell: (row) => new Date(row.updatedAt).toLocaleString("id-ID")
      }
    ],
    []
  );

  return (
    <PageContainer>
      <PageHeader
        title="Pasien"
        description="Kelola master data pasien."
        actionHref="/patients/new"
        actionLabel="Tambah pasien"
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="patient-search">Cari pasien</Label>
              <Input
                id="patient-search"
                onChange={(event) => setQ(event.target.value)}
                placeholder="Cari nama atau no. RM…"
                value={q}
              />
            </div>
            <Button
              disabled={patients.isFetching}
              onClick={() => patients.refetch()}
              variant="secondary"
            >
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={patients.data?.data ?? []}
            emptyMessage="Belum ada pasien yang tercatat."
            error={patients.isError ? getApiErrorMessage(patients.error) : null}
            getRowId={(row) => row.id}
            loading={patients.isLoading}
            onRetry={() => { void patients.refetch(); }}
            rowActions={(row) => (
              <div className="flex justify-end gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/patients/${row.id}/edit`}>Ubah</Link>
                </Button>
                <Button
                  disabled={del.isPending}
                  onClick={() => setPendingDelete(row)}
                  size="sm"
                  variant="destructive"
                >
                  Hapus
                </Button>
              </div>
            )}
            searchable={false}
          />
        </CardContent>
      </Card>

      <ConfirmDialog
        confirmLabel="Hapus pasien"
        description={`Pasien ${pendingDelete?.name ?? ""} akan dihapus. Tindakan ini tidak dapat dibatalkan.`}
        destructive
        loading={del.isPending}
        onConfirm={() => { if (pendingDelete) del.mutate(pendingDelete.id); }}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        open={Boolean(pendingDelete)}
        title="Konfirmasi hapus pasien"
      />
    </PageContainer>
  );
}

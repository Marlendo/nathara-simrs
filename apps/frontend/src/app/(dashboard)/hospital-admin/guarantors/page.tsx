"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/guarantors/page.tsx
 * @description [F2 / AC-1] Master Penjamin (admin): CRUD minimal kode + nama.
 * Jenis/kontrak & integrasi eksternal DITAHAN; NOL seed demo (tabel kosong saat awal).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/components/shared/feedback";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createGuarantor,
  deleteGuarantor,
  listGuarantors,
  type GuarantorRef,
  updateGuarantor
} from "@/lib/guarantors-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

type Editing = { id: string; code: string; name: string };

export default function GuarantorsPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ code: "", name: "" });
  const [editing, setEditing] = useState<Editing | null>(null);

  const columns: DataTableColumn<GuarantorRef>[] = [
    {
      id: "code",
      header: "Kode",
      sortable: true,
      cell: (row) => editing?.id === row.id ? (
        <Input value={editing.code} onChange={(e) => setEditing((v) => v ? { ...v, code: e.target.value } : v)} />
      ) : <span className="font-mono text-xs">{row.code}</span>
    },
    {
      id: "name",
      header: "Nama",
      sortable: true,
      cell: (row) => editing?.id === row.id ? (
        <Input value={editing.name} onChange={(e) => setEditing((v) => v ? { ...v, name: e.target.value } : v)} />
      ) : row.name
    }
  ];

  const guarantors = useQuery({ queryKey: ["f2-guarantors"], queryFn: listGuarantors });
  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f2-guarantors"] });
  };

  const add = useMutation({
    mutationFn: () => createGuarantor({ code: form.code.trim(), name: form.name.trim() }),
    onSuccess: async () => {
      toast.success("Penjamin dibuat");
      setForm({ code: "", name: "" });
      await refresh();
    },
    onError
  });

  const save = useMutation({
    mutationFn: (value: Editing) => updateGuarantor(value.id, { code: value.code.trim(), name: value.name.trim() }),
    onSuccess: async () => {
      toast.success("Penjamin diperbarui");
      setEditing(null);
      await refresh();
    },
    onError
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteGuarantor(id),
    onSuccess: async () => {
      toast.success("Penjamin dihapus");
      await refresh();
    },
    onError
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Penjamin"
        description="Nathara SIMRS · kode + nama. Penjamin dipakai di pendaftaran, tagihan, dan laporan harian."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tambah Penjamin</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Kode penjamin</Label>
              <Input
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="mis. UMUM, BPJS, ASR-01"
              />
            </div>
            <div className="space-y-1">
              <Label>Nama penjamin</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="mis. Pasien Umum / BPJS Kesehatan"
              />
            </div>
          </div>
          <Button onClick={() => add.mutate()} disabled={add.isPending || !form.code.trim() || !form.name.trim()}>
            Simpan penjamin
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar Penjamin</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={guarantors.data ?? []}
            emptyMessage="Belum ada penjamin — pasien tanpa penjamin tampil sebagai UMUM/MANDIRI."
            error={guarantors.isError ? getApiErrorMessage(guarantors.error) : null}
            getRowId={(row) => row.id}
            loading={guarantors.isLoading}
            onRetry={() => { void guarantors.refetch(); }}
            rowActions={(row) => editing?.id === row.id ? (
              <div className="flex justify-end gap-2">
                <Button
                  disabled={save.isPending || !editing.code.trim() || !editing.name.trim()}
                  onClick={() => save.mutate(editing)}
                  size="sm"
                >
                  Simpan
                </Button>
                <Button onClick={() => setEditing(null)} size="sm" variant="secondary">Batal</Button>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <Button
                  onClick={() => setEditing({ id: row.id, code: row.code, name: row.name })}
                  size="sm"
                  variant="outline"
                >
                  Ubah
                </Button>
                <Button
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(row.id)}
                  size="sm"
                  variant="destructive"
                >
                  Hapus
                </Button>
              </div>
            )}
          />
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/guarantors/page.tsx
 * @description [F2 / AC-1] Master Penjamin (admin): CRUD minimal kode + nama.
 * Jenis/kontrak & integrasi eksternal DITAHAN; NOL seed demo (tabel kosong saat awal).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  createGuarantor,
  deleteGuarantor,
  listGuarantors,
  updateGuarantor
} from "@/lib/guarantors-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

type Editing = { id: string; code: string; name: string };

export default function GuarantorsPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ code: "", name: "" });
  const [editing, setEditing] = useState<Editing | null>(null);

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
          {guarantors.isLoading ? <LoadingBlock label="Memuat penjamin…" /> : null}
          {guarantors.isError ? (
            <ErrorBlock message={getApiErrorMessage(guarantors.error)} onRetry={() => guarantors.refetch()} />
          ) : null}
          {guarantors.data?.length === 0 ? <EmptyBlock message="Belum ada penjamin — pasien tanpa penjamin tampil sebagai UMUM/MANDIRI" /> : null}

          {guarantors.data && guarantors.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(guarantors.data ?? []).map((g) => (
                  <TableRow key={g.id}>
                    <TableCell className="font-mono text-xs">
                      {editing?.id === g.id ? (
                        <Input
                          value={editing.code}
                          onChange={(e) => setEditing((v) => (v ? { ...v, code: e.target.value } : v))}
                        />
                      ) : (
                        g.code
                      )}
                    </TableCell>
                    <TableCell>
                      {editing?.id === g.id ? (
                        <Input
                          value={editing.name}
                          onChange={(e) => setEditing((v) => (v ? { ...v, name: e.target.value } : v))}
                        />
                      ) : (
                        g.name
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {editing?.id === g.id ? (
                          <>
                            <Button
                              size="sm"
                              onClick={() => save.mutate(editing)}
                              disabled={save.isPending || !editing.code.trim() || !editing.name.trim()}
                            >
                              Simpan
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                              Batal
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setEditing({ id: g.id, code: g.code, name: g.name })}>
                              Ubah
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => remove.mutate(g.id)}
                              disabled={remove.isPending}
                            >
                              Hapus
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/staff/other-support/page.tsx
 * @description [F7 / AC-1] UI penunjang "Lainnya" ekstensibel: kategori = data,
 * order via mekanisme bersama F3, validasi hasil via pola F4, tagihan via jalur F6.
 * NOL kode baru per kategori, NOL tarif karangan, NOL PACS, NOL login lokal.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  createSupportCatalog,
  createSupportOrder,
  getApiErrorMessage,
  getBillableItem,
  inputSupportResult,
  listSupportCatalog,
  listSupportOrders,
  verifySupportResult,
  type F7ResultStatus,
  type SupportOrderRow
} from "@/lib/f7-api";

const selectClass = "h-9 rounded-md border bg-background px-2 text-sm";

function statusVariant(status: F7ResultStatus): "warning" | "default" | "success" {
  if (status === "PENDING") return "warning";
  if (status === "VERIFIED") return "default";
  return "success";
}

export default function OtherSupportPage() {
  const qc = useQueryClient();
  const [catalogId, setCatalogId] = useState("");
  const [visitId, setVisitId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [notes, setNotes] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [resultDrafts, setResultDrafts] = useState<Record<string, string>>({});

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f7-support"] });
  };

  const catalogQuery = useQuery({
    queryKey: ["f7-support", "catalog"],
    queryFn: () => listSupportCatalog({ limit: 100 })
  });
  const ordersQuery = useQuery({
    queryKey: ["f7-support", "orders"],
    queryFn: () => listSupportOrders({ limit: 100 })
  });

  const createCatalogMutation = useMutation({
    mutationFn: () => createSupportCatalog({ code: newCode.trim(), name: newName.trim(), category: newCategory.trim() }),
    onSuccess: async () => {
      toast.success("Kategori penunjang ditambahkan — tanpa perubahan kode");
      setNewCode(""); setNewName(""); setNewCategory("");
      await refresh();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const createOrderMutation = useMutation({
    mutationFn: () => createSupportOrder({
      visitId: visitId.trim(), doctorId: doctorId.trim(), catalogId, ...(notes.trim() ? { notes: notes.trim() } : {})
    }),
    onSuccess: async () => {
      toast.success("Order penunjang dibuat via mekanisme order bersama");
      setVisitId(""); setDoctorId(""); setNotes("");
      await refresh();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const inputResultMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => inputSupportResult(id, { resultText: text }),
    onSuccess: async () => { toast.success("Hasil diinput — menunggu validasi"); await refresh(); },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<F7ResultStatus, "PENDING"> }) => verifySupportResult(id, status),
    onSuccess: async (_data, variables) => {
      toast.success(variables.status === "APPROVED" ? "Hasil disetujui — tersedia untuk tagihan" : "Hasil diverifikasi");
      await refresh();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const billableMutation = useMutation({
    mutationFn: (id: string) => getBillableItem(id),
    onSuccess: (data) => {
      toast.info(`${data.invoiceItem.name} — tarif: ${data.tariffStatus}. ${data.note}`);
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const catalogRows = catalogQuery.data?.data ?? [];
  const orderRows = ordersQuery.data?.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pemeriksaan Penunjang Lainnya"
        description="Kategori ekstensibel: tipe baru = baris katalog baru, tanpa deploy kode. Order memakai mekanisme bersama, validasi memakai rantai F4."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Katalog Penunjang</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Kode" value={newCode} onChange={(e) => setNewCode(e.target.value)} />
              <Input placeholder="Nama" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <Input placeholder="Kategori (teks bebas)" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
            </div>
            <Button
              size="sm"
              disabled={!newCode.trim() || !newName.trim() || !newCategory.trim() || createCatalogMutation.isPending}
              onClick={() => createCatalogMutation.mutate()}
            >
              Tambah Kategori
            </Button>
            {catalogQuery.isLoading ? <LoadingBlock label="Memuat katalog..." /> : null}
            {catalogQuery.isError ? <ErrorBlock message={getApiErrorMessage(catalogQuery.error)} /> : null}
            {!catalogQuery.isFetching && catalogRows.length === 0 ? (
              <EmptyBlock message="Belum ada kategori penunjang." />
            ) : null}
            <ul className="space-y-1 text-sm">
              {catalogRows.map((row) => (
                <li key={row.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <span>{row.name} <span className="text-xs text-muted-foreground">({row.code})</span></span>
                  <Badge variant={row.isActive ? "success" : "outline"}>{row.category}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Buat Order Penunjang</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Jenis Penunjang</Label>
              <select className={selectClass} value={catalogId} onChange={(e) => setCatalogId(e.target.value)}>
                <option value="">Pilih katalog…</option>
                {catalogRows.filter((row) => row.isActive).map((row) => (
                  <option key={row.id} value={row.id}>{row.name} ({row.category})</option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label>ID Kunjungan</Label><Input value={visitId} onChange={(e) => setVisitId(e.target.value)} /></div>
              <div className="space-y-1"><Label>ID Dokter Peminta</Label><Input value={doctorId} onChange={(e) => setDoctorId(e.target.value)} /></div>
            </div>
            <div className="space-y-1"><Label>Catatan</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <Button
              size="sm"
              disabled={!catalogId || !visitId.trim() || !doctorId.trim() || createOrderMutation.isPending}
              onClick={() => createOrderMutation.mutate()}
            >
              Buat Order
            </Button>
            <p className="text-xs text-muted-foreground">Tarif penunjang belum ditetapkan pemilik dokumen — tidak ada angka karangan.</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Daftar Order & Validasi Hasil</CardTitle></CardHeader>
        <CardContent>
          {ordersQuery.isLoading ? <LoadingBlock label="Memuat order..." /> : null}
          {ordersQuery.isError ? <ErrorBlock message={getApiErrorMessage(ordersQuery.error)} /> : null}
          {!ordersQuery.isFetching && orderRows.length === 0 ? <EmptyBlock message="Belum ada order penunjang." /> : null}
          {orderRows.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. Order</TableHead><TableHead>Pasien</TableHead><TableHead>Jenis</TableHead>
                  <TableHead>Status</TableHead><TableHead>Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orderRows.map((row: SupportOrderRow) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-xs">{row.clinicalOrder?.number ?? "—"}</TableCell>
                    <TableCell>{row.clinicalOrder?.visit.patient.name ?? "—"}</TableCell>
                    <TableCell>{row.catalog.name} <span className="text-xs text-muted-foreground">({row.catalog.category})</span></TableCell>
                    <TableCell><Badge variant={statusVariant(row.status)}>{row.status}</Badge></TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Input
                          className="h-8 w-40 text-xs"
                          placeholder="Isi hasil…"
                          value={resultDrafts[row.id] ?? ""}
                          onChange={(e) => setResultDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))}
                        />
                        <Button
                          size="sm" variant="outline"
                          disabled={!resultDrafts[row.id]?.trim() || inputResultMutation.isPending}
                          onClick={() => inputResultMutation.mutate({ id: row.id, text: resultDrafts[row.id]?.trim() ?? "" })}
                        >Input</Button>
                        {row.status === "PENDING" ? (
                          <Button size="sm" variant="outline" disabled={verifyMutation.isPending}
                            onClick={() => verifyMutation.mutate({ id: row.id, status: "VERIFIED" })}>Verifikasi</Button>
                        ) : null}
                        {row.status === "PENDING" || row.status === "VERIFIED" ? (
                          <Button size="sm" disabled={verifyMutation.isPending}
                            onClick={() => verifyMutation.mutate({ id: row.id, status: "APPROVED" })}>Setujui</Button>
                        ) : null}
                        {row.status === "APPROVED" ? (
                          <Button size="sm" variant="outline" disabled={billableMutation.isPending}
                            onClick={() => billableMutation.mutate(row.id)}>Item Tagihan</Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          <p className="mt-3 text-xs text-muted-foreground">
            Hasil PENDING tidak tersedia untuk tagihan/RME. File/gambar = objek R2 generik, BUKAN PACS.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

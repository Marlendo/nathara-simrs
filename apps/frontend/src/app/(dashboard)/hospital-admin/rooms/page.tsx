"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/rooms/page.tsx
 * @description [F1 / OPSI B] Master Ruang & Bed penuh — CRUD + kapasitas turunan (AC-R1, AC-R2).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/components/shared/feedback";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, StatusBadge } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createBed,
  createRoom,
  deleteRoom,
  getApiErrorMessage,
  listBeds,
  listRooms,
  setBedActive,
  type F1Bed,
  type F1Room
} from "@/lib/f1-api";

export default function F1RoomsPage() {
  const qc = useQueryClient();
  const [roomForm, setRoomForm] = useState({ code: "", name: "", description: "" });
  const [bedForm, setBedForm] = useState({ code: "", roomId: "" });

  const roomColumns: DataTableColumn<F1Room>[] = [
    { id: "code", header: "Kode", sortable: true, cell: (row) => <span className="font-mono text-xs">{row.code}</span> },
    { id: "name", header: "Nama", sortable: true, cell: (row) => <span className="font-medium">{row.name}</span> },
    { id: "capacity", header: "Kapasitas", align: "right", sortable: true },
    { id: "occupied", header: "Terisi", align: "right", sortable: true },
    { id: "available", header: "Kosong", align: "right", sortable: true }
  ];

  const bedColumns: DataTableColumn<F1Bed>[] = [
    { id: "code", header: "Kode", sortable: true, cell: (row) => <span className="font-mono text-xs">{row.code}</span> },
    { id: "room", header: "Ruang", value: (row) => row.room.name, cell: (row) => row.room.name },
    { id: "status", header: "Status", sortable: true, value: (row) => row.status, cell: (row) => <StatusBadge status={row.status} tone={row.status === "NON_AKTIF" ? "neutral" : undefined} /> }
  ];

  const rooms = useQuery({ queryKey: ["f1-rooms"], queryFn: listRooms });
  const beds = useQuery({ queryKey: ["f1-beds"], queryFn: () => listBeds() });

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f1-rooms"] });
    await qc.invalidateQueries({ queryKey: ["f1-beds"] });
  };
  const addRoom = useMutation({
    mutationFn: () => createRoom({
      code: roomForm.code.trim(),
      name: roomForm.name.trim(),
      ...(roomForm.description ? { description: roomForm.description } : {})
    }),
    onSuccess: async () => {
      toast.success("Ruang dibuat"); setRoomForm({ code: "", name: "", description: "" }); await refresh();
    },
    onError
  });
  const removeRoom = useMutation({
    mutationFn: (id: string) => deleteRoom(id),
    onSuccess: async () => { toast.success("Ruang dihapus"); await refresh(); },
    onError
  });
  const addBed = useMutation({
    mutationFn: () => createBed({ code: bedForm.code.trim(), roomId: bedForm.roomId }),
    onSuccess: async () => { toast.success("Bed dibuat"); setBedForm({ code: "", roomId: "" }); await refresh(); },
    onError
  });
  const toggleBed = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => setBedActive(id, isActive),
    onSuccess: async () => { toast.success("Status bed diperbarui"); await refresh(); },
    onError
  });

  if (rooms.isError) return <ErrorState message={getApiErrorMessage(rooms.error)} onRetry={() => rooms.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Master Ruang & Bed" description="Nathara SIMRS · kapasitas ruang = jumlah bed aktif; hunian TERISI/KOSONG akurat." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Tambah Ruang</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1"><Label>Kode ruang</Label><Input value={roomForm.code} onChange={(e) => setRoomForm((f) => ({ ...f, code: e.target.value }))} placeholder="mis. R-301" /></div>
            <div className="space-y-1"><Label>Nama ruang</Label><Input value={roomForm.name} onChange={(e) => setRoomForm((f) => ({ ...f, name: e.target.value }))} placeholder="mis. Bangsal Melati" /></div>
            <div className="space-y-1"><Label>Keterangan</Label><Input value={roomForm.description} onChange={(e) => setRoomForm((f) => ({ ...f, description: e.target.value }))} placeholder="Opsional" /></div>
            <Button onClick={() => addRoom.mutate()} disabled={addRoom.isPending || !roomForm.code || !roomForm.name}>Simpan ruang</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Tambah Bed</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Ruang</Label>
              <select
                className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={bedForm.roomId}
                onChange={(e) => setBedForm((f) => ({ ...f, roomId: e.target.value }))}
              >
                <option value="">— pilih ruang —</option>
                {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label>Kode/nomor bed</Label><Input value={bedForm.code} onChange={(e) => setBedForm((f) => ({ ...f, code: e.target.value }))} placeholder="mis. B-01" /></div>
            <Button onClick={() => addBed.mutate()} disabled={addBed.isPending || !bedForm.roomId || !bedForm.code}>Simpan bed</Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Daftar Ruang</CardTitle></CardHeader>
        <CardContent>
          <DataTable
            columns={roomColumns}
            data={rooms.data ?? []}
            emptyMessage="Belum ada ruang."
            getRowId={(row) => row.id}
            loading={rooms.isLoading}
            onRetry={() => { void rooms.refetch(); }}
            rowActions={(row) => (
              <Button
                disabled={removeRoom.isPending}
                onClick={() => removeRoom.mutate(row.id)}
                size="sm"
                variant="destructive"
              >
                Hapus
              </Button>
            )}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Daftar Bed</CardTitle></CardHeader>
        <CardContent>
          <DataTable
            columns={bedColumns}
            data={beds.data ?? []}
            emptyMessage="Belum ada bed."
            getRowId={(row) => row.id}
            loading={beds.isLoading}
            onRetry={() => { void beds.refetch(); }}
            rowActions={(row) => (
              <Button
                disabled={toggleBed.isPending || (row.status === "TERISI" && row.isActive)}
                onClick={() => toggleBed.mutate({ id: row.id, isActive: !row.isActive })}
                size="sm"
                variant="outline"
              >
                {row.isActive ? "Non-aktifkan" : "Aktifkan"}
              </Button>
            )}
          />
        </CardContent>
      </Card>
    </div>
  );
}

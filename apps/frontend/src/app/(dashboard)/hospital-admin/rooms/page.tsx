"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/rooms/page.tsx
 * @description [F1 / OPSI B] Master Ruang & Bed penuh — CRUD + kapasitas turunan (AC-R1, AC-R2).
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
import {
  createBed,
  createRoom,
  deleteRoom,
  getApiErrorMessage,
  listBeds,
  listRooms,
  setBedActive,
  type HunianStatus
} from "@/lib/f1-api";

const STATUS_VARIANT: Record<HunianStatus, "default" | "success" | "danger" | "outline"> = {
  TERISI: "danger",
  KOSONG: "success",
  NON_AKTIF: "outline"
};

export default function F1RoomsPage() {
  const qc = useQueryClient();
  const [roomForm, setRoomForm] = useState({ code: "", name: "", description: "" });
  const [bedForm, setBedForm] = useState({ code: "", roomId: "" });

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

  if (rooms.isError) return <ErrorBlock message={getApiErrorMessage(rooms.error)} onRetry={() => rooms.refetch()} />;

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
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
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
          {rooms.isLoading ? <LoadingBlock label="Memuat ruang…" /> : null}
          {rooms.data?.length === 0 ? <EmptyBlock message="Belum ada ruang" /> : null}
          {rooms.data && rooms.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead><TableHead>Nama</TableHead><TableHead>Kapasitas</TableHead>
                  <TableHead>Terisi</TableHead><TableHead>Kosong</TableHead><TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(rooms.data ?? []).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.code}</TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell>{r.capacity}</TableCell>
                    <TableCell>{r.occupied}</TableCell>
                    <TableCell>{r.available}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="destructive" size="sm" onClick={() => removeRoom.mutate(r.id)} disabled={removeRoom.isPending}>
                        Hapus
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Daftar Bed</CardTitle></CardHeader>
        <CardContent>
          {beds.isLoading ? <LoadingBlock label="Memuat bed…" /> : null}
          {beds.data?.length === 0 ? <EmptyBlock message="Belum ada bed" /> : null}
          {beds.data && beds.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead><TableHead>Ruang</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(beds.data ?? []).map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-mono text-xs">{b.code}</TableCell>
                    <TableCell>{b.room.name}</TableCell>
                    <TableCell><Badge variant={STATUS_VARIANT[b.status]}>{b.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => toggleBed.mutate({ id: b.id, isActive: !b.isActive })}
                        disabled={toggleBed.isPending || (b.status === "TERISI" && b.isActive)}
                      >
                        {b.isActive ? "Non-aktifkan" : "Aktifkan"}
                      </Button>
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

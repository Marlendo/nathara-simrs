"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/occupancy/page.tsx
 * @description [F1 / OPSI B] Penempatan pasien: masuk / pindah / keluar atomik + status hunian per ruang (AC-R2/R3/R4).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  checkIn,
  checkOut,
  getApiErrorMessage,
  getRoomStatus,
  listOccupancies,
  listPathwayVisits,
  listRooms,
  transfer
} from "@/lib/f1-api";

export default function F1OccupancyPage() {
  const qc = useQueryClient();
  const [roomId, setRoomId] = useState("");
  const [visitId, setVisitId] = useState("");
  const [bedId, setBedId] = useState("");
  const [toBedId, setToBedId] = useState("");

  const rooms = useQuery({ queryKey: ["f1-rooms"], queryFn: listRooms });
  const ranap = useQuery({
    queryKey: ["f1-visits", { jalur: "RANAP" }],
    queryFn: () => listPathwayVisits({ jalur: "RANAP", page: 1, limit: 100 })
  });
  const status = useQuery({
    queryKey: ["f1-room-status", roomId],
    queryFn: () => getRoomStatus(roomId),
    enabled: Boolean(roomId)
  });
  const active = useQuery({
    queryKey: ["f1-occupancies", { active: "true" }],
    queryFn: () => listOccupancies({ active: "true" })
  });

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f1-occupancies"] });
    await qc.invalidateQueries({ queryKey: ["f1-room-status"] });
    await qc.invalidateQueries({ queryKey: ["f1-rooms"] });
    await qc.invalidateQueries({ queryKey: ["f1-visits"] });
  };
  const masuk = useMutation({
    mutationFn: () => checkIn({ visitId, bedId }),
    onSuccess: async () => { toast.success("Pasien ditempatkan — bed TERISI"); setBedId(""); await refresh(); },
    onError
  });
  const pindah = useMutation({
    mutationFn: () => transfer({ visitId, toBedId, ...(bedId ? { fromBedId: bedId } : {}) }),
    onSuccess: async () => { toast.success("Pindah bed berhasil (atomik)"); setToBedId(""); await refresh(); },
    onError
  });
  const keluar = useMutation({
    mutationFn: (id: string) => checkOut({ visitId: id }),
    onSuccess: async () => { toast.success("Hunian dilepas — bed KOSONG"); await refresh(); },
    onError
  });

  const emptyBeds = (status.data?.beds ?? []).filter((b) => b.status === "KOSONG");
  const occupiedBeds = (status.data?.beds ?? []).filter((b) => b.status === "TERISI");
  const currentForVisit = occupiedBeds.find((b) => b.visit?.id === visitId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Penempatan Pasien"
        description="Nathara SIMRS · masuk/pindah/keluar atomik; bed terisi, non-aktif, atau ruang penuh ditolak."
      />

      <Card>
        <CardHeader><CardTitle className="text-base">Ruang & Status Hunian</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label>Pilih ruang</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={roomId}
              onChange={(e) => { setRoomId(e.target.value); setBedId(""); setToBedId(""); }}
            >
              <option value="">— pilih ruang —</option>
              {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
            </select>
          </div>
          {roomId && status.isLoading ? <LoadingBlock label="Memuat status ruang…" /> : null}
          {roomId && status.isError ? <ErrorBlock message={getApiErrorMessage(status.error)} /> : null}
          {status.data ? (
            <>
              <p className="text-sm">
                Kapasitas <strong>{status.data.capacity}</strong> · Terisi <strong>{status.data.occupied}</strong> · Kosong <strong>{status.data.available}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                {(status.data.beds ?? []).map((b) => (
                  <Badge key={b.id} variant={b.status === "TERISI" ? "danger" : b.status === "KOSONG" ? "success" : "outline"}>
                    {b.code} · {b.status}
                  </Badge>
                ))}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Masuk / Pindah Bed</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Kunjungan Ranap</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={visitId}
                onChange={(e) => { setVisitId(e.target.value); setBedId(""); setToBedId(""); }}
              >
                <option value="">— pilih kunjungan Ranap —</option>
                {(ranap.data?.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>{v.patient.mrn} · {v.patient.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Bed asal (untuk pindah; opsional)</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={bedId}
                onChange={(e) => setBedId(e.target.value)}
              >
                <option value="">{currentForVisit ? `Terdeteksi: ${currentForVisit.code}` : "— tidak ada hunian aktif —"}</option>
                {occupiedBeds.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Bed tujuan</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={toBedId}
                onChange={(e) => setToBedId(e.target.value)}
              >
                <option value="">— pilih bed kosong —</option>
                {emptyBeds.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => masuk.mutate()} disabled={masuk.isPending || !visitId || !toBedId}>Masuk (assign bed)</Button>
              <Button variant="secondary" onClick={() => pindah.mutate()} disabled={pindah.isPending || !visitId || !toBedId}>Pindah bed</Button>
            </div>
            {status.data && status.data.available === 0 ? (
              <p className="text-sm text-amber-700">Ruang penuh — penempatan akan ditolak (over-capacity).</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Hunian Aktif</CardTitle></CardHeader>
          <CardContent>
            {active.isLoading ? <LoadingBlock label="Memuat hunian…" /> : null}
            {active.isError ? <ErrorBlock message={getApiErrorMessage(active.error)} onRetry={() => active.refetch()} /> : null}
            {active.data?.length === 0 ? <EmptyBlock message="Belum ada hunian aktif" /> : null}
            {active.data && active.data.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Pasien</TableHead><TableHead>Ruang</TableHead><TableHead>Bed</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {(active.data ?? []).map((o) => (
                    <TableRow key={o.id}>
                      <TableCell>{o.visit.patient.name}</TableCell>
                      <TableCell>{o.bed.room.name}</TableCell>
                      <TableCell className="font-mono text-xs">{o.bed.code}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => keluar.mutate(o.visitId)} disabled={keluar.isPending}>
                          Keluar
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
    </div>
  );
}

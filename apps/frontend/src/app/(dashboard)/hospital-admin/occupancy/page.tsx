"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/occupancy/page.tsx
 * @description [F1 / OPSI B] Penempatan pasien: masuk / pindah / keluar atomik + status hunian per ruang (AC-R2/R3/R4).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/components/shared/feedback";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, statusLabel } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import {
  checkIn,
  checkOut,
  getApiErrorMessage,
  getRoomStatus,
  listOccupancies,
  listPathwayVisits,
  listRooms,
  transfer,
  type F1Occupancy
} from "@/lib/f1-api";

export default function F1OccupancyPage() {
  const qc = useQueryClient();
  const [roomId, setRoomId] = useState("");
  const [visitId, setVisitId] = useState("");
  const [bedId, setBedId] = useState("");
  const [toBedId, setToBedId] = useState("");

  const columns: DataTableColumn<F1Occupancy>[] = [
    { id: "patient", header: "Pasien", value: (row) => row.visit.patient.name },
    { id: "room", header: "Ruang", value: (row) => row.bed.room.name },
    { id: "bed", header: "Bed", value: (row) => row.bed.code, cell: (row) => <span className="font-mono text-xs">{row.bed.code}</span> }
  ];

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
              className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={roomId}
              onChange={(e) => { setRoomId(e.target.value); setBedId(""); setToBedId(""); }}
            >
              <option value="">— pilih ruang —</option>
              {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
            </select>
          </div>
          {roomId && status.isLoading ? <LoadingState label="Memuat status ruang…" /> : null}
          {roomId && status.isError ? <ErrorState message={getApiErrorMessage(status.error)} /> : null}
          {status.data ? (
            <>
              <p className="text-sm">
                Kapasitas <strong>{status.data.capacity}</strong> · Terisi <strong>{status.data.occupied}</strong> · Kosong <strong>{status.data.available}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                {(status.data.beds ?? []).map((b) => (
                  <StatusBadge key={b.id} status={b.status} label={`${b.code} · ${statusLabel(b.status)}`} tone={b.status === "NON_AKTIF" ? "neutral" : undefined} />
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
                className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              <p className="text-sm text-warning">Ruang penuh — penempatan akan ditolak (melebihi kapasitas).</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Hunian Aktif</CardTitle></CardHeader>
          <CardContent>
            <DataTable
              columns={columns}
              data={active.data ?? []}
              emptyMessage="Belum ada hunian aktif."
              error={active.isError ? getApiErrorMessage(active.error) : null}
              getRowId={(row) => row.id}
              loading={active.isLoading}
              onRetry={() => { void active.refetch(); }}
              rowActions={(row) => (
                <Button
                  disabled={keluar.isPending}
                  onClick={() => keluar.mutate(row.visitId)}
                  size="sm"
                  variant="outline"
                >
                  Keluar
                </Button>
              )}
              searchable={false}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

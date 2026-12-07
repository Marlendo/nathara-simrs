"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/visits/[id]/closure/page.tsx
 * @description [F5 / AC-1..4] Penutupan kunjungan eksplisit Nathara SIMRS:
 * Pulang • Discharge • Rujukan + Akhiri kunjungan (cek lunas/RME di backend).
 * Endpoint baru memakai cookie sesi SSO httpOnly — NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/shared/feedback";

import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import {
  endVisit,
  getApiErrorMessage,
  getClosure,
  recordClosure,
  type F5ClosureType
} from "@/lib/f5-api";

const OUTPUTS: { type: F5ClosureType; label: string; hint: string }[] = [
  { type: "PULANG", label: "Pulang", hint: "Pasien pulang setelah pelayanan selesai." },
  { type: "DISCHARGE", label: "Discharge", hint: "Pasien rawat inap keluar dari perawatan." },
  { type: "RUJUKAN", label: "Rujukan", hint: "Pasien dirujuk ke unit/faskes lain (tujuan dicatat teks bebas)." }
];

export default function F5ClosurePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["f5-closure", id], queryFn: () => getClosure(id) });

  const [type, setType] = useState<F5ClosureType>("PULANG");
  const [destination, setDestination] = useState("");
  const [notes, setNotes] = useState("");

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["f5-closure", id] });
    await qc.invalidateQueries({ queryKey: ["f1-visit", id] });
    await qc.invalidateQueries({ queryKey: ["f1-visits"] });
  };
  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));

  const save = useMutation({
    mutationFn: () =>
      recordClosure(id, {
        type,
        ...(destination.trim() ? { destination: destination.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {})
      }),
    onSuccess: async () => { toast.success("Penutupan tercatat"); await invalidate(); },
    onError
  });
  const end = useMutation({
    mutationFn: () => endVisit(id),
    onSuccess: async () => { toast.success("Kunjungan ditutup"); await invalidate(); },
    onError
  });

  if (state.isLoading) return <LoadingState label="Memuat penutupan kunjungan…" />;
  if (state.isError) return <ErrorState message={getApiErrorMessage(state.error)} onRetry={() => state.refetch()} />;
  if (!state.data) return null;

  const s = state.data;
  const closed = Boolean(s.endedAt);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Penutupan kunjungan"
        description="Tentukan keluaran kunjungan, lalu akhiri setelah tagihan dan RME siap."
        action={
          <Button asChild variant="outline">
            <Link href={`/hospital-admin/visits/${id}`}>Kembali ke detail</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={closed ? "outline" : "default"}>
          {closed ? "DITUTUP" : "MASIH BERJALAN"}
        </Badge>
        {s.closureType ? <Badge variant="outline">{s.closureType}</Badge> : null}
        {s.endedAt ? <span className="text-muted-foreground">Ditutup {new Date(s.endedAt).toLocaleString("id-ID")}</span> : null}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">1. Bentuk keluaran (wajib sebelum end)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Pilih tepat satu: Pulang, Discharge, atau Rujukan. Bisa dikoreksi selama kunjungan belum ditutup.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {OUTPUTS.map((o) => (
              <button
                key={o.type}
                type="button"
                disabled={closed}
                onClick={() => setType(o.type)}
                className={`rounded-card bg-muted/50 p-3 text-left text-sm transition-colors ${
                  type === o.type ? "bg-primary/10 ring-1 ring-primary/30" : "bg-muted/40 hover:bg-muted/70"
                } ${closed ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className="block font-medium">{o.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{o.hint}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor="f5-destination">Tujuan rujukan (opsional)</label>
              <Input
                id="f5-destination"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Contoh: Poli Jantung / RS rujukan"
                disabled={closed}
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor="f5-notes">Catatan penutupan (opsional)</label>
              <Input
                id="f5-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan ringkas"
                disabled={closed}
              />
            </div>
          </div>
          <Button onClick={() => save.mutate()} disabled={closed || save.isPending}>
            Simpan penutupan
          </Button>
          {s.closure ? (
            <p className="text-sm text-muted-foreground">
              Tercatat: {s.closure.type} · {new Date(s.closure.closedAt).toLocaleString("id-ID")}
              {s.closure.destination ? ` · ${s.closure.destination}` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">2. Akhiri kunjungan</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Backend menolak bila penutupan belum dicatat, tagihan belum lunas/tertanggung penjamin, RME belum final,
            atau resume belum terbit (Fase 6). Setelah ditutup, kunjungan bersifat read-only untuk order, hasil, dan billing baru.
          </p>
          <Button
            variant="destructive"
            onClick={() => end.mutate()}
            disabled={closed || end.isPending}
          >
            Akhiri kunjungan
          </Button>
          {closed ? <p className="text-sm text-muted-foreground">Kunjungan sudah ditutup — tidak ada aksi lagi.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

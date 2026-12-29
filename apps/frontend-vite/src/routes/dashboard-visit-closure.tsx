/**
 * @file dashboard-visit-closure.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visit-closure.tsx
 * @description [SA-SIMRS-0033 / F5] Penutupan kunjungan eksplisit Nathara SIMRS:
 * Pulang • Discharge • Rujukan + Akhiri kunjungan (prasyarat dicek BE).
 * [D4] Error prasyarat `end` tampil INLINE di kartu 2 selain toast.
 * Sesi internal/SSO lewat `api` existing; NOL login lokal, NOL portal pasien.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { Link, useParams } from "@/lib/navigation";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import {
  endVisit,
  getApiErrorMessage as getApiError,
  getVisitClosure,
  recordVisitClosure,
  type VisitClosureType
} from "@/lib/simrs-api";

const OUTPUTS: { type: VisitClosureType; label: string; hint: string }[] = [
  { type: "PULANG", label: "Pulang", hint: "Pasien pulang setelah pelayanan selesai." },
  { type: "DISCHARGE", label: "Discharge", hint: "Pasien rawat inap keluar dari perawatan." },
  { type: "RUJUKAN", label: "Rujukan", hint: "Pasien dirujuk ke unit/faskes lain (tujuan dicatat teks bebas)." }
];

export default function DashboardVisitClosurePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["dashboard-visit-closure", id], queryFn: () => getVisitClosure(id) });
  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write");

  const [type, setType] = useState<VisitClosureType>("PULANG");
  const [destination, setDestination] = useState("");
  const [notes, setNotes] = useState("");
  const [endError, setEndError] = useState<string | null>(null);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["dashboard-visit-closure", id] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visit", id] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visits"] });
  };
  const onError = (error: unknown) => toast.error(getApiError(error));

  const save = useMutation({
    mutationFn: () =>
      recordVisitClosure(id, {
        type,
        ...(destination.trim() ? { destination: destination.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {})
      }),
    onSuccess: async () => {
      toast.success("Penutupan tercatat");
      await invalidate();
    },
    onError
  });
  const end = useMutation({
    mutationFn: () => endVisit(id),
    onSuccess: async () => {
      setEndError(null);
      toast.success("Kunjungan ditutup");
      await invalidate();
    },
    onError: (error) => {
      setEndError(getApiError(error));
      onError(error);
    }
  });

  if (state.isLoading) return <PageContainer><LoadingState label="Memuat penutupan kunjungan…" /></PageContainer>;
  if (state.isError) {
    return (
      <PageContainer>
        <ErrorState message={getApiError(state.error)} onRetry={() => state.refetch()} />
      </PageContainer>
    );
  }
  if (!state.data) return null;

  const s = state.data;
  const closed = Boolean(s.endedAt);
  const readOnly = closed || !canWrite;

  return (
    <PageContainer>
      <PageHeader
        title="Penutupan kunjungan"
        description="Tentukan keluaran kunjungan, lalu akhiri setelah tagihan dan RME siap."
        action={
          <Button asChild variant="outline">
            <Link href={`/dashboard/visits/${id}`}>Kembali ke detail</Link>
          </Button>
        }
      />

      {!canWrite ? (
        <p className="rounded-card bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          Mode baca-saja — pencatatan keluaran dan pengakhiran kunjungan hanya untuk Dokter/Perawat.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={closed ? "outline" : "default"}>{closed ? "DITUTUP" : "MASIH BERJALAN"}</Badge>
        {s.closureType ? <Badge variant="outline">{s.closureType}</Badge> : null}
        {s.endedAt ? <span className="text-muted-foreground">Ditutup {new Date(s.endedAt).toLocaleString("id-ID")}</span> : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Bentuk keluaran (wajib sebelum end)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Pilih tepat satu: Pulang, Discharge, atau Rujukan. Bisa dikoreksi selama kunjungan belum ditutup.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {OUTPUTS.map((o) => (
              <button
                key={o.type}
                type="button"
                disabled={readOnly}
                onClick={() => setType(o.type)}
                className={`rounded-card bg-muted/50 p-3 text-left text-sm transition-colors ${
                  type === o.type ? "bg-primary/10 ring-1 ring-primary/30" : "bg-muted/40 hover:bg-muted/70"
                } ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className="block font-medium">{o.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{o.hint}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor="visit-destination">Tujuan rujukan (opsional)</label>
              <Input
                id="visit-destination"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Contoh: Poli Jantung / RS rujukan"
                disabled={readOnly}
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor="visit-notes">Catatan penutupan (opsional)</label>
              <Input
                id="visit-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan ringkas"
                disabled={readOnly}
              />
            </div>
          </div>
          {canWrite ? (
            <Button onClick={() => save.mutate()} disabled={closed || save.isPending}>
              Simpan penutupan
            </Button>
          ) : null}
          {s.closure ? (
            <p className="text-sm text-muted-foreground">
              Tercatat: {s.closure.type} · {new Date(s.closure.closedAt).toLocaleString("id-ID")}
              {s.closure.destination ? ` · ${s.closure.destination}` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Akhiri kunjungan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Backend menolak bila penutupan belum dicatat, tagihan belum lunas/tertanggung penjamin, RME belum final,
            atau resume belum terbit (Fase 6). Setelah ditutup, kunjungan bersifat read-only untuk order, hasil, dan billing baru.
          </p>
          {canWrite ? (
            <Button variant="destructive" onClick={() => end.mutate()} disabled={closed || end.isPending}>
              Akhiri kunjungan
            </Button>
          ) : null}
          {/* [D4] Pesan prasyarat BE tampil inline di kartu 2 (bukan hanya toast). */}
          {endError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {endError}
            </p>
          ) : null}
          {closed ? <p className="text-sm text-muted-foreground">Kunjungan sudah ditutup — tidak ada aksi lagi.</p> : null}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

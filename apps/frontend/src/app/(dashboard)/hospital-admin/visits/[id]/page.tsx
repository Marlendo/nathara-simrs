"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/visits/[id]/page.tsx
 * @description [F1] Detail kunjungan: rantai Poli→Dokter→Asesmen, Triage IGD, Admisi Ranap, hunian (AC-2/3/4).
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
  getApiErrorMessage,
  getPathwayVisit,
  updateAdmission,
  upsertAssessment,
  upsertTriage,
  type F1Visit
} from "@/lib/f1-api";
import { listClinicalOrders } from "@/lib/f3-api";
import { guarantorLabel } from "@/lib/guarantors-api";

function Chain({ visit }: { visit: F1Visit }) {
  return (
    <div className="grid gap-3 md:grid-cols-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Poli / Departemen</CardTitle></CardHeader>
        <CardContent className="text-sm">{visit.department?.name ?? "—"}</CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Dokter</CardTitle></CardHeader>
        <CardContent className="text-sm">{visit.doctor?.name ?? "—"} <span className="text-muted-foreground">({visit.doctor?.code})</span></CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Asesmen</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {visit.assessments.length > 0 ? `Tercatat · ${visit.assessments.length} entri` : "Belum ada entri asesmen"}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Penjamin</CardTitle></CardHeader>
        <CardContent className="text-sm">{guarantorLabel(visit.guarantor)}</CardContent>
      </Card>
    </div>
  );
}

export default function F1VisitDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();
  const visit = useQuery({ queryKey: ["f1-visit", id], queryFn: () => getPathwayVisit(id) });
  // [F3 / AC-2] Order dari ketiga jalur terdaftar di Visit yang sama.
  const visitOrders = useQuery({
    queryKey: ["f3-orders-visit", id],
    queryFn: () => listClinicalOrders({ visitId: id, limit: 100 })
  });

  const [notes, setNotes] = useState("");
  const [triageNotes, setTriageNotes] = useState("");
  const [actionReferred, setActionReferred] = useState(false);
  const [reason, setReason] = useState("");
  const [careReferred, setCareReferred] = useState(false);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["f1-visit", id] });
    await qc.invalidateQueries({ queryKey: ["f1-visits"] });
  };
  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const saveAssessment = useMutation({
    mutationFn: () => upsertAssessment(id, notes),
    onSuccess: async () => { toast.success("Asesmen tersimpan"); await invalidate(); },
    onError
  });
  const saveTriage = useMutation({
    mutationFn: () => upsertTriage(id, { notes: triageNotes, actionReferred }),
    onSuccess: async () => { toast.success("Triage tersimpan"); await invalidate(); },
    onError
  });
  const saveAdmission = useMutation({
    mutationFn: () => updateAdmission(id, { reason, careReferred }),
    onSuccess: async () => { toast.success("Admisi Ranap diperbarui"); await invalidate(); },
    onError
  });

  if (visit.isLoading) return <LoadingState label="Memuat detail kunjungan…" />;
  if (visit.isError) return <ErrorState message={getApiErrorMessage(visit.error)} onRetry={() => visit.refetch()} />;
  if (!visit.data) return null;
  const v = visit.data;
  const jalur = v.jalur;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Kunjungan ${v.patient?.name ?? ""}`}
        description={`${v.patient?.mrn ?? "-"} · ${new Date(v.startedAt).toLocaleString("id-ID")}`}
        action={
          <div className="flex items-center gap-2">
            <Badge variant="default">{jalur}</Badge>
            {/* [F6 / AC-2] Resume medis (terbit saat RME FINAL). */}
            <Button asChild variant="outline">
              <Link href={`/hospital-admin/visits/${id}/resume`}>Resume medis</Link>
            </Button>
            {/* [F5] Aksi penutupan eksplisit (Pulang/Discharge/Rujukan + end). */}
            <Button asChild variant="outline">
              <Link href={`/hospital-admin/visits/${id}/closure`}>Tutup kunjungan</Link>
            </Button>
          </div>
        }
      />

      <Chain visit={v} />

      {(jalur === "RAJAL" || jalur === "IGD") ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Asesmen minimum</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Isi klinis final dan pemeriksa masih DITAHAN — cukup catatan umum, relasi asesmen sudah terbentuk saat kunjungan dibuat.
            </p>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan asesmen (opsional)" />
            <Button onClick={() => saveAssessment.mutate()} disabled={saveAssessment.isPending}>Simpan asesmen</Button>
            {(v.assessments ?? []).map((a) => (
              <p key={a.id} className="rounded-md bg-muted p-2 text-sm">
                {a.notes || "(catatan kosong)"} · {new Date(a.assessedAt).toLocaleString("id-ID")}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {jalur === "IGD" ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Triage IGD</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">Skala triage final DITAHAN. Record triage wajib ada sebelum order (Fase 3).</p>
            <Input value={triageNotes} onChange={(e) => setTriageNotes(e.target.value)} placeholder="Catatan triage (opsional)" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={actionReferred} onChange={(e) => setActionReferred(e.target.checked)} />
              Tindakan IGD — rujukan ke Fase 3
            </label>
            <Button onClick={() => saveTriage.mutate()} disabled={saveTriage.isPending}>Simpan triage</Button>
            {(v.triages ?? []).map((t) => (
              <p key={t.id} className="rounded-md bg-muted p-2 text-sm">
                {t.notes || "(catatan kosong)"} · actionReferred={String(t.actionReferred)}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {jalur === "RANAP" ? (
        <>
          <Card>
            <CardHeader><CardTitle className="text-base">Admisi Ranap</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Terpisah dari pendaftaran. Discharge/pulang menjadi Fase 5 (belum tersedia di sini).</p>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Alasan admisi (opsional)" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={careReferred} onChange={(e) => setCareReferred(e.target.checked)} />
                Perawatan — rujukan ke Fase 3
              </label>
              <Button onClick={() => saveAdmission.mutate()} disabled={saveAdmission.isPending}>Simpan admisi</Button>
              {v.admission ? <p className="text-sm text-muted-foreground">Admisi tercatat · {new Date(v.admission.admittedAt).toLocaleString("id-ID")}</p> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Penempatan (Master Ruang/Bed)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {(v.occupancies ?? []).filter((o) => !o.endedAt).map((o) => (
                <p key={o.id} className="rounded-md bg-muted p-2 text-sm">
                  {o.bed.room.name} · Bed {o.bed.code} · mulai {new Date(o.startedAt).toLocaleString("id-ID")}
                </p>
              ))}
              {(v.occupancies ?? []).filter((o) => !o.endedAt).length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ditempatkan di bed mana pun.</p>
              ) : null}
              <Button asChild variant="outline"><Link href="/hospital-admin/occupancy">Kelola penempatan</Link></Button>
            </CardContent>
          </Card>
        </>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">Order kunjungan (F3)</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Lab · Radio · Konsultasi · Tindakan tercatat di satu mekanisme; jalur asal mengikuti kunjungan ini.
          </p>
          {visitOrders.data?.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada order.</p>
          ) : null}
          {(visitOrders.data?.data ?? []).map((o) => (
            <p key={o.id} className="rounded-md bg-muted p-2 text-sm">
              <span className="font-mono text-xs">{o.number}</span> · {o.type} · {o.status} ·{" "}
              {new Date(o.orderedAt).toLocaleString("id-ID")}
            </p>
          ))}
          <Button asChild variant="outline"><Link href="/staff/orders">Buka order bersama</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}

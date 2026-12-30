/**
 * @file dashboard-visit-detail.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visit-detail.tsx
 * @description [SA-SIMRS-0033] Detail kunjungan Nathara SIMRS: rantai
 * Poli→Dokter→Asesmen→Penjamin + asesmen RAJAL/IGD, triage IGD, admisi RANAP
 * dan penempatan baca-saja. Pintu internal `/visits/:id`; gating `visits.write`.
 * [D2] Kartu Order kunjungan dihapus v1 (endpoint `/orders` SSO-only).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  sanitizeAssessmentHtml,
  validateAssessmentValue
} from "@/lib/assessment-html";
import { guarantorLabel } from "@/lib/guarantors-api";
import { Link, useParams } from "@/lib/navigation";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import {
  getApiErrorMessage as getApiError,
  getVisit,
  updateVisitAdmission,
  upsertVisitAssessment,
  upsertVisitTriage
} from "@/lib/simrs-api";
import type { AssessmentEditorValue } from "@/lib/assessment-html";
import type { VisitDetail } from "@/lib/types";

// [SA-SIMRS-0036] Lazy: router mengimpor semua route secara statis, jadi TipTap
// tidak boleh masuk bundle awal (hanya dimuat di kartu asesmen mode tulis).
const AssessmentEditor = lazy(() => import("@/components/assessment-editor"));

function Chain({ visit }: { visit: VisitDetail }) {
  return (
    <div className="grid gap-3 md:grid-cols-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Poli / Departemen</CardTitle></CardHeader>
        <CardContent className="text-sm">{visit.department?.name ?? "—"}</CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Dokter</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {visit.doctor?.name ?? "—"} <span className="text-muted-foreground">({visit.doctor?.code})</span>
        </CardContent>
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

export default function DashboardVisitDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write");

  const visit = useQuery({ queryKey: ["dashboard-visit", id], queryFn: () => getVisit(id) });

  const [assessment, setAssessment] = useState<AssessmentEditorValue>(() =>
    validateAssessmentValue("", "")
  );
  const [editorKey, setEditorKey] = useState(0);
  const [triageNotes, setTriageNotes] = useState("");
  const [actionReferred, setActionReferred] = useState(false);
  const [reason, setReason] = useState("");
  const [careReferred, setCareReferred] = useState(false);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["dashboard-visit", id] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visits"] });
  };
  const onError = (error: unknown) => toast.error(getApiError(error));
  const saveAssessment = useMutation({
    mutationFn: () => upsertVisitAssessment(id, assessment.html),
    onSuccess: async () => {
      toast.success("Asesmen tersimpan");
      setEditorKey((current) => current + 1);
      setAssessment(validateAssessmentValue("", ""));
      await invalidate();
    },
    onError
  });
  const handleSaveAssessment = () => {
    if (assessment.empty) {
      toast.error("Tulis asesmen terlebih dahulu.");
      return;
    }
    if (assessment.overLimit) {
      toast.error("Asesmen terlalu panjang — kurangi isi asesmen.");
      return;
    }
    saveAssessment.mutate();
  };
  const saveTriage = useMutation({
    mutationFn: () => upsertVisitTriage(id, { notes: triageNotes, actionReferred }),
    onSuccess: async () => {
      toast.success("Triage tersimpan");
      await invalidate();
    },
    onError
  });
  const saveAdmission = useMutation({
    mutationFn: () => updateVisitAdmission(id, { reason, careReferred }),
    onSuccess: async () => {
      toast.success("Admisi Ranap diperbarui");
      await invalidate();
    },
    onError
  });

  if (visit.isLoading) return <PageContainer><LoadingState label="Memuat detail kunjungan…" /></PageContainer>;
  if (visit.isError) {
    return (
      <PageContainer>
        <ErrorState message={getApiError(visit.error)} onRetry={() => visit.refetch()} />
      </PageContainer>
    );
  }
  if (!visit.data) return null;
  const v = visit.data;
  const jalur = v.jalur;

  return (
    <PageContainer>
      <PageHeader
        title={`Kunjungan ${v.patient?.name ?? ""}`}
        description={`${v.patient?.mrn ?? "-"} · ${new Date(v.startedAt).toLocaleString("id-ID")}`}
        action={
          <div className="flex items-center gap-2">
            <Badge variant="default">{jalur}</Badge>
            <Button asChild variant="outline">
              <Link href={`/dashboard/visits/${id}/resume`}>Resume medis</Link>
            </Button>
            {canWrite ? (
              <Button asChild variant="outline">
                <Link href={`/dashboard/visits/${id}/closure`}>Tutup kunjungan</Link>
              </Button>
            ) : null}
          </div>
        }
      />

      {!canWrite ? (
        <p className="rounded-card bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          Mode baca-saja: perubahan asesmen/triage/admisi dan penutupan hanya untuk Dokter/Perawat.
        </p>
      ) : null}

      <Chain visit={v} />

      {(jalur === "RAJAL" || jalur === "IGD") ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Asesmen minimum</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Isi klinis final dan pemeriksa masih DITAHAN — cukup catatan umum, relasi asesmen sudah terbentuk saat kunjungan dibuat.
            </p>
            {canWrite ? (
              <>
                <Suspense fallback={<Input disabled placeholder="Memuat editor asesmen…" />}>
                  <AssessmentEditor
                    key={editorKey}
                    disabled={saveAssessment.isPending}
                    onChange={setAssessment}
                  />
                </Suspense>
                <Button
                  onClick={handleSaveAssessment}
                  disabled={saveAssessment.isPending || assessment.empty || assessment.overLimit}
                >
                  Simpan asesmen
                </Button>
              </>
            ) : null}
            {(v.assessments ?? []).map((a) => {
              const safeHtml = a.notes?.trim() ? sanitizeAssessmentHtml(a.notes) : "";
              // [DEV-SIMRS-0071] `assessedAt` = waktu record pertama dibuat;
              // tampilkan `updatedAt` (waktu simpan terakhir) sesuai semantik upsert.
              const edited = new Date(a.updatedAt).getTime() > new Date(a.createdAt).getTime();
              return (
                <div
                  key={a.id}
                  className="rounded-md bg-muted p-2 text-sm [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:text-base [&_h2]:font-semibold [&_p]:my-1"
                >
                  {safeHtml ? <div dangerouslySetInnerHTML={{ __html: safeHtml }} /> : <span>(catatan kosong)</span>}
                  <span className="text-muted-foreground">
                    {" · "}{edited ? "terakhir diubah " : ""}{new Date(a.updatedAt).toLocaleString("id-ID")}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {jalur === "IGD" ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Triage IGD</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">Skala triage final DITAHAN. Record triage wajib ada sebelum order (Fase 3).</p>
            {canWrite ? (
              <>
                <Input value={triageNotes} onChange={(e) => setTriageNotes(e.target.value)} placeholder="Catatan triage (opsional)" />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={actionReferred} onChange={(e) => setActionReferred(e.target.checked)} />
                  Tindakan IGD — rujukan ke Fase 3
                </label>
                <Button onClick={() => saveTriage.mutate()} disabled={saveTriage.isPending}>Simpan triage</Button>
              </>
            ) : null}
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
              <p className="text-xs text-muted-foreground">Terpisah dari pendaftaran. Discharge/pulang menjadi Fase 5.</p>
              {canWrite ? (
                <>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Alasan admisi (opsional)" />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={careReferred} onChange={(e) => setCareReferred(e.target.checked)} />
                    Perawatan — rujukan ke Fase 3
                  </label>
                  <Button onClick={() => saveAdmission.mutate()} disabled={saveAdmission.isPending}>Simpan admisi</Button>
                </>
              ) : null}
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
            </CardContent>
          </Card>
        </>
      ) : null}
    </PageContainer>
  );
}

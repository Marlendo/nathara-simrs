/**
 * @file dashboard-visit-detail.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visit-detail.tsx
 * @description [SA-SIMRS-0033] Detail kunjungan Nathara SIMRS: rantai
 * Poli→Dokter→Asesmen→Penjamin + triage IGD, admisi RANAP dan penempatan
 * baca-saja. Pintu internal `/visits/:id`; gating `visits.write`.
 * [D2] Kartu Order kunjungan dihapus v1 (endpoint `/orders` SSO-only).
 * [SA-SIMRS-0037 / sec_simrs_0037] Section RME internal: buat/edit draft,
 * lihat status + alasan gerbang tagihan, finalisasi (+ resume terbit otomatis).
 * [SA-SIMRS-0038 / sec_simrs_0038] Kartu asesmen lama dicabut dari FE;
 * section RME menjadi satu kolom WYSIWYG "Isi RME" → field `assessment`,
 * payload satu kunci `{ assessment }`, helper sanitasi tunggal, sink HTML tunggal.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { lazy, Suspense, useEffect, useState } from "react";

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
  createMedicalRecord,
  finalizeMedicalRecord,
  getApiErrorMessage as getApiError,
  getMedicalRecordByVisit,
  getVisit,
  updateMedicalRecord,
  updateVisitAdmission,
  upsertVisitTriage
} from "@/lib/simrs-api";
import type { AssessmentEditorValue } from "@/lib/assessment-html";
import type { MedicalRecord, VisitDetail } from "@/lib/types";

// [SA-SIMRS-0036 / SA-SIMRS-0038] Lazy: router mengimpor semua route secara
// statis, jadi TipTap tidak boleh masuk bundle awal (hanya dimuat di section
// RME mode tulis).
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

/** [sec_simrs_0038 putusan #2] Field lama — BACA-SAJA, tidak pernah ditulis form baru. */
export const LEGACY_RME_FIELDS = [
  { key: "chiefComplaint", label: "Keluhan utama" },
  { key: "subjective", label: "Subjektif (S)" },
  { key: "objective", label: "Objektif (O)" },
  { key: "plan", label: "Rencana (P)" }
] as const;

export function legacyRmeEntries(record?: MedicalRecord) {
  return LEGACY_RME_FIELDS
    .map((field) => ({ key: field.key, label: field.label, value: String(record?.[field.key] ?? "") }))
    .filter((entry) => entry.value.trim().length > 0);
}

/** [SA-SIMRS-0038 §2.2] Satu kunci untuk create & update — HTML tersanitasi. */
export function rmeAssessmentPayload(value: AssessmentEditorValue): { assessment: string } {
  return { assessment: sanitizeAssessmentHtml(value.html) };
}

/** [SA-SIMRS-0038 §3.2] Guard UI: kosong / over-limit ditolak sebelum request. */
export function rmeAssessmentSaveError(value: AssessmentEditorValue): string | null {
  if (value.empty) return "Tulis asesmen terlebih dahulu.";
  if (value.overLimit) return "Asesmen terlalu panjang — kurangi isi asesmen.";
  return null;
}

/** [SA-SIMRS-0038 §3.2] Seed editor draft existing lewat helper tunggal. */
export function rmeEditorSeed(assessment: string | null | undefined): string {
  return sanitizeAssessmentHtml(assessment);
}

/** Meniru predikat gerbang finalize BE (`medical-records.service.ts:200-202`). */
export function billingReadyForRme(visit: VisitDetail): boolean {
  const invoicePaid = visit.invoice?.status === "PAID";
  const visitGuarantorId = visit.guarantorId ?? visit.guarantor?.id ?? null;
  const guarantorCovered =
    Boolean(visitGuarantorId) && Boolean(visit.invoice) && visit.invoice?.guarantorId === visitGuarantorId;
  return invoicePaid || guarantorCovered;
}

function rmeStatusLabel(status: string): string {
  switch (status) {
    case "DRAFT": return "Draft";
    case "IN_PROGRESS": return "Dalam pengerjaan";
    case "FINAL": return "Final";
    case "ARCHIVED": return "Terarsip";
    default: return status;
  }
}

/** Presentasi murni section RME (memudahkan verifikasi seluruh state tanpa SSR-query quirk). */
export function MedicalRecordSectionView({
  visitId,
  visit,
  profileReady,
  canReadRme,
  canWriteRme,
  canFinalizeRme,
  record,
  loading,
  notFound,
  loadError,
  inlineError,
  editorValue,
  editorSeed,
  editorKey,
  onEditorChange,
  onCreate,
  onSave,
  onFinalize,
  onRetry,
  createPending,
  savePending,
  finalizePending
}: {
  visitId: string;
  visit: VisitDetail;
  profileReady: boolean;
  canReadRme: boolean;
  canWriteRme: boolean;
  canFinalizeRme: boolean;
  record?: MedicalRecord;
  loading: boolean;
  notFound: boolean;
  loadError: unknown;
  inlineError: string | null;
  editorValue: AssessmentEditorValue;
  editorSeed: string;
  editorKey: string;
  onEditorChange: (value: AssessmentEditorValue) => void;
  onCreate: () => void;
  onSave: () => void;
  onFinalize: () => void;
  onRetry: () => void;
  createPending: boolean;
  savePending: boolean;
  finalizePending: boolean;
}) {
  if (!profileReady) return null;
  if (!canReadRme) {
    return (
      <p className="rounded-card bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
        RME tidak tersedia untuk peran Anda
      </p>
    );
  }

  const readOnly = Boolean(visit.endedAt);
  const status = record?.status;
  const isFinal = status === "FINAL";
  const isEditableStatus = status === "DRAFT" || status === "IN_PROGRESS";
  const finalizeReason = !visit.invoice
    ? "Tagihan belum dibuat — buat tagihan di Billing terlebih dahulu (RME draft sudah cukup)."
    : !billingReadyForRme(visit)
      ? "Tagihan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME."
      : null;

  const legacyEntries = legacyRmeEntries(record);
  const legacyBlock = legacyEntries.length > 0 ? (
    <div className="space-y-1 rounded-md bg-muted/40 p-2 text-xs text-muted-foreground" data-legacy-rme="">
      <p className="font-medium">Catatan RME lama (baca-saja, tidak digabung ke &ldquo;Isi RME&rdquo;)</p>
      {legacyEntries.map((entry) => (
        <p key={entry.key}>
          <span className="font-medium">{entry.label}: </span>
          <span className="whitespace-pre-wrap">{entry.value}</span>
        </p>
      ))}
    </div>
  ) : null;

  const editorBlock = (submitLabel: string, onSubmit: () => void, pending: boolean) => (
    <div className="space-y-2">
      <label className="text-xs font-medium" htmlFor="rme-assessment">Isi RME</label>
      <Suspense fallback={<Input disabled placeholder="Memuat editor RME…" />}>
        <AssessmentEditor
          key={editorKey}
          disabled={pending}
          initialHtml={editorSeed}
          onChange={onEditorChange}
        />
      </Suspense>
      {editorValue.empty && !editorValue.overLimit ? (
        <p role="alert" className="text-xs text-destructive">Tulis asesmen terlebih dahulu.</p>
      ) : null}
      <Button
        disabled={pending || editorValue.empty || editorValue.overLimit}
        onClick={onSubmit}
      >
        {pending ? "Menyimpan…" : submitLabel}
      </Button>
    </div>
  );

  const safeAssessmentHtml = record ? sanitizeAssessmentHtml(record.assessment) : "";

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">Rekam Medis Elektronik (RME)</CardTitle>
          {record ? <Badge variant="outline">{rmeStatusLabel(status!)}</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <p className="text-sm text-muted-foreground">Memuat RME…</p> : null}

        {loadError && !notFound ? (
          <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            <p>Gagal memuat RME: {getApiError(loadError)}</p>
            <Button onClick={onRetry} size="sm" variant="outline">Coba lagi</Button>
          </div>
        ) : null}

        {notFound ? (
          <>
            <p className="text-xs text-muted-foreground">
              RME kunjungan belum dibuat. Tagihan hanya dapat dibuat setelah RME draft ada.
            </p>
            {canWriteRme && !readOnly ? editorBlock("Buat RME draft", onCreate, createPending) : null}
          </>
        ) : null}

        {record ? (
          <>
            {isFinal && record.signedAt ? (
              <p className="text-xs text-muted-foreground">
                Difinalkan {new Date(record.signedAt).toLocaleString("id-ID")}
              </p>
            ) : null}
            {legacyBlock}
            <div>
              <p className="text-xs font-medium text-muted-foreground">Isi RME</p>
              {safeAssessmentHtml ? (
                <div
                  className="rme-assessment-content whitespace-pre-wrap text-sm [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:text-base [&_h2]:font-semibold [&_p]:my-1"
                  dangerouslySetInnerHTML={{ __html: safeAssessmentHtml }}
                />
              ) : (
                <p className="text-sm">—</p>
              )}
            </div>
            {record.vitalSigns ? (
              <p className="text-xs text-muted-foreground">
                Tanda vital (data existing): {JSON.stringify(record.vitalSigns)}
              </p>
            ) : null}

            {isEditableStatus && canWriteRme && !readOnly
              ? editorBlock("Simpan perubahan", onSave, savePending)
              : null}

            {isEditableStatus && !readOnly ? (
              canFinalizeRme ? (
                <div className="space-y-1">
                  <Button disabled={finalizePending || Boolean(finalizeReason)} onClick={onFinalize}>
                    {finalizePending ? "Memfinalkan…" : "Finalisasi RME"}
                  </Button>
                  {finalizeReason ? (
                    <p className="text-xs text-muted-foreground">{finalizeReason}</p>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Finalisasi hanya untuk Dokter/Admin RS</p>
              )
            ) : null}

            {isFinal ? (
              <div>
                <Button asChild variant="outline">
                  <Link href={`/dashboard/visits/${visitId}/resume`}>Resume medis</Link>
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {inlineError ? (
          <p className="text-sm text-destructive" role="alert">{inlineError}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MedicalRecordSection({
  visitId,
  visit,
  profileReady,
  canReadRme,
  canWriteRme,
  canFinalizeRme
}: {
  visitId: string;
  visit: VisitDetail;
  profileReady: boolean;
  canReadRme: boolean;
  canWriteRme: boolean;
  canFinalizeRme: boolean;
}) {
  const qc = useQueryClient();
  const rme = useQuery({
    queryKey: ["dashboard-visit-rme", visitId],
    queryFn: () => getMedicalRecordByVisit(visitId),
    enabled: canReadRme,
    refetchOnMount: false,
    retry: false
  });

  const record = rme.data;
  const [editorValue, setEditorValue] = useState<AssessmentEditorValue>(() =>
    validateAssessmentValue("", "")
  );
  const [editorSeed, setEditorSeed] = useState(() => rmeEditorSeed(record?.assessment));
  const [hydratedFor, setHydratedFor] = useState<string | null>(record?.id ?? null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Hydration sekali per record id (pola closure): jangan menimpa ketikan saat
  // query di-invalidate; remount editor hanya saat berpindah record.
  useEffect(() => {
    if (!record || hydratedFor === record.id) return;
    setEditorSeed(rmeEditorSeed(record.assessment));
    setEditorValue(validateAssessmentValue("", ""));
    setHydratedFor(record.id);
  }, [record, hydratedFor]);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["dashboard-visit-rme", visitId] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visit", visitId] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visits"] });
  };
  const onError = (error: unknown) => {
    const message = getApiError(error);
    setInlineError(message);
    toast.error(message);
  };

  const create = useMutation({
    mutationFn: () => createMedicalRecord(visitId, rmeAssessmentPayload(editorValue)),
    onSuccess: async () => {
      setInlineError(null);
      toast.success("RME draft dibuat");
      await invalidate();
    },
    onError: (error: unknown) => {
      onError(error);
      void rme.refetch(); // balapan dua tab: tampilkan draft yang sudah ada
    }
  });
  const save = useMutation({
    mutationFn: () => updateMedicalRecord(record!.id, rmeAssessmentPayload(editorValue)),
    onSuccess: async () => {
      setInlineError(null);
      toast.success("RME diperbarui");
      await invalidate();
    },
    onError
  });
  const finalize = useMutation({
    mutationFn: () => finalizeMedicalRecord(record!.id),
    onSuccess: async () => {
      setInlineError(null);
      toast.success("RME difinalkan — resume medis terbit");
      await invalidate();
    },
    onError
  });

  const handleCreate = () => {
    const reason = rmeAssessmentSaveError(editorValue);
    if (reason) {
      toast.error(reason);
      return;
    }
    create.mutate();
  };
  const handleSave = () => {
    const reason = rmeAssessmentSaveError(editorValue);
    if (reason) {
      toast.error(reason);
      return;
    }
    save.mutate();
  };

  return (
    <MedicalRecordSectionView
      canFinalizeRme={canFinalizeRme}
      canReadRme={canReadRme}
      canWriteRme={canWriteRme}
      createPending={create.isPending}
      editorKey={`rme-editor-${hydratedFor ?? "new"}`}
      editorSeed={editorSeed}
      editorValue={editorValue}
      finalizePending={finalize.isPending}
      inlineError={inlineError}
      loadError={rme.error}
      loading={rme.isLoading}
      notFound={axios.isAxiosError(rme.error) && rme.error.response?.status === 404}
      onEditorChange={setEditorValue}
      onFinalize={() => finalize.mutate()}
      onRetry={() => void rme.refetch()}
      onSave={handleSave}
      onCreate={handleCreate}
      profileReady={profileReady}
      record={record}
      savePending={save.isPending}
      visit={visit}
      visitId={visitId}
    />
  );
}

export default function DashboardVisitDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const profileReady = profile.isSuccess && Boolean(profile.data);
  const profilePerms = profile.data ?? { permissions: [], roles: [] };
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write");
  const canReadRme = hasPermission(profilePerms, "medical-records.read");
  const canWriteRme = hasPermission(profilePerms, "medical-records.write");
  const canFinalizeRme = hasPermission(profilePerms, "medical-records.finalize");

  const visit = useQuery({ queryKey: ["dashboard-visit", id], queryFn: () => getVisit(id) });

  const [triageNotes, setTriageNotes] = useState("");
  const [actionReferred, setActionReferred] = useState(false);
  const [reason, setReason] = useState("");
  const [careReferred, setCareReferred] = useState(false);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["dashboard-visit", id] });
    await qc.invalidateQueries({ queryKey: ["dashboard-visits"] });
  };
  const onError = (error: unknown) => toast.error(getApiError(error));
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

      <MedicalRecordSection
        canFinalizeRme={canFinalizeRme}
        canReadRme={canReadRme}
        canWriteRme={canWriteRme}
        profileReady={profileReady}
        visit={v}
        visitId={id}
      />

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

/**
 * @file dashboard-visit-detail.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visit-detail.tsx
 * @description [SA-SIMRS-0033] Detail kunjungan Nathara SIMRS: rantai
 * Poli→Dokter→Asesmen→Penjamin + asesmen RAJAL/IGD, triage IGD, admisi RANAP
 * dan penempatan baca-saja. Pintu internal `/visits/:id`; gating `visits.write`.
 * [D2] Kartu Order kunjungan dihapus v1 (endpoint `/orders` SSO-only).
 * [SA-SIMRS-0037 / sec_simrs_0037] Section RME internal: buat/edit draft,
 * lihat status + alasan gerbang tagihan, finalisasi (+ resume terbit otomatis).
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
import { Textarea } from "@/components/ui/textarea";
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
  upsertVisitAssessment,
  upsertVisitTriage
} from "@/lib/simrs-api";
import type { AssessmentEditorValue } from "@/lib/assessment-html";
import type { MedicalRecord, VisitDetail } from "@/lib/types";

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

/** [SA-SIMRS-0037 §3] Field persis DTO create/update — label Bahasa Indonesia. */
export const RME_FIELDS = [
  { key: "chiefComplaint", label: "Keluhan utama", placeholder: "Keluhan utama pasien" },
  { key: "subjective", label: "Subjektif (S)", placeholder: "Catatan subjektif / anamnesis" },
  { key: "objective", label: "Objektif (O)", placeholder: "Hasil pemeriksaan objektif" },
  { key: "assessment", label: "Asesmen (A)", placeholder: "Asesmen / diagnosis kerja" },
  { key: "plan", label: "Rencana (P)", placeholder: "Rencana pemeriksaan / terapi" }
] as const;

export type RmeFormState = {
  chiefComplaint: string;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

const EMPTY_RME_FORM: RmeFormState = {
  chiefComplaint: "",
  subjective: "",
  objective: "",
  assessment: "",
  plan: ""
};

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
  form,
  onFormChange,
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
  form: RmeFormState;
  onFormChange: (key: keyof RmeFormState, value: string) => void;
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

  const fields = (
    <div className="space-y-3">
      {RME_FIELDS.map((field) => (
        <div key={field.key} className="space-y-1">
          <label className="text-xs font-medium" htmlFor={`rme-${field.key}`}>{field.label}</label>
          <Textarea
            disabled={createPending || savePending}
            id={`rme-${field.key}`}
            onChange={(event) => onFormChange(field.key, event.target.value)}
            placeholder={field.placeholder}
            value={form[field.key]}
          />
        </div>
      ))}
    </div>
  );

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
            {canWriteRme && !readOnly ? (
              <>
                {fields}
                <Button disabled={createPending} onClick={onCreate}>
                  {createPending ? "Menyimpan…" : "Buat RME draft"}
                </Button>
              </>
            ) : null}
          </>
        ) : null}

        {record ? (
          <>
            {isFinal && record.signedAt ? (
              <p className="text-xs text-muted-foreground">
                Difinalkan {new Date(record.signedAt).toLocaleString("id-ID")}
              </p>
            ) : null}
            {RME_FIELDS.map((field) => (
              <div key={field.key}>
                <p className="text-xs font-medium text-muted-foreground">{field.label}</p>
                <p className="whitespace-pre-wrap text-sm">{String(record[field.key] ?? "") || "—"}</p>
              </div>
            ))}
            {record.vitalSigns ? (
              <p className="text-xs text-muted-foreground">
                Tanda vital (data existing): {JSON.stringify(record.vitalSigns)}
              </p>
            ) : null}

            {isEditableStatus && canWriteRme && !readOnly ? (
              <>
                {fields}
                <Button disabled={savePending} onClick={onSave}>
                  {savePending ? "Menyimpan…" : "Simpan perubahan"}
                </Button>
              </>
            ) : null}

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
  const [form, setForm] = useState<RmeFormState>(() =>
    record
      ? {
          chiefComplaint: record.chiefComplaint ?? "",
          subjective: record.subjective ?? "",
          objective: record.objective ?? "",
          assessment: record.assessment ?? "",
          plan: record.plan ?? ""
        }
      : EMPTY_RME_FORM
  );
  const [hydratedFor, setHydratedFor] = useState<string | null>(record?.id ?? null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Hydration sekali (pola closure): jangan menimpa ketikan saat query di-invalidate.
  useEffect(() => {
    if (!record || hydratedFor === record.id) return;
    setForm({
      chiefComplaint: record.chiefComplaint ?? "",
      subjective: record.subjective ?? "",
      objective: record.objective ?? "",
      assessment: record.assessment ?? "",
      plan: record.plan ?? ""
    });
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
    mutationFn: () => createMedicalRecord(visitId, form),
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
    mutationFn: () => updateMedicalRecord(record!.id, form),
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

  return (
    <MedicalRecordSectionView
      canFinalizeRme={canFinalizeRme}
      canReadRme={canReadRme}
      canWriteRme={canWriteRme}
      createPending={create.isPending}
      finalizePending={finalize.isPending}
      form={form}
      inlineError={inlineError}
      loadError={rme.error}
      loading={rme.isLoading}
      notFound={axios.isAxiosError(rme.error) && rme.error.response?.status === 404}
      onFinalize={() => finalize.mutate()}
      onFormChange={(key, value) => setForm((prev) => ({ ...prev, [key]: value }))}
      onRetry={() => void rme.refetch()}
      onSave={() => save.mutate()}
      onCreate={() => create.mutate()}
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

      <MedicalRecordSection
        canFinalizeRme={canFinalizeRme}
        canReadRme={canReadRme}
        canWriteRme={canWriteRme}
        profileReady={profileReady}
        visit={v}
        visitId={id}
      />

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

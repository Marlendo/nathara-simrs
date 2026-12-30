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
 * [SA-SIMRS-0039 / sec_simrs_0039] Section RME = empat kolom WYSIWYG SOAP
 * (Subjective/Objective/Assessment/Plan), payload subset kolom terisi (tanpa
 * chiefComplaint), mitigasi kolom-dikosongkan, komponen baca per-field (1 sink).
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
  ASSESSMENT_MAX_LENGTH,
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

/** [SA-SIMRS-0039 §2.2] Empat kolom SOAP kanonis (urutan S→O→A→P). */
export const SOAP_FIELDS = [
  { key: "subjective", label: "Subjective (S)" },
  { key: "objective", label: "Objective (O)" },
  { key: "assessment", label: "Assessment (A)" },
  { key: "plan", label: "Plan (P)" }
] as const;

export type SoapField = (typeof SOAP_FIELDS)[number]["key"];
export type SoapEditorValues = Record<SoapField, AssessmentEditorValue>;
export type SoapEditorSeeds = Record<SoapField, string>;

export function emptySoapEditorValues(): SoapEditorValues {
  const empty = validateAssessmentValue("", "");
  return { subjective: empty, objective: empty, assessment: empty, plan: empty };
}

/** [SA-SIMRS-0039 §2.2] Payload create/PATCH: HANYA kolom terisi-teks, HTML tersanitasi. */
export function rmeSoapPayload(values: SoapEditorValues): Partial<Record<SoapField, string>> {
  const payload: Partial<Record<SoapField, string>> = {};
  for (const { key } of SOAP_FIELDS) {
    const value = values[key];
    if (!value.empty) payload[key] = sanitizeAssessmentHtml(value.html);
  }
  return payload;
}

/** [SA-SIMRS-0039 §2.2] Guard UI: over-limit di kolom mana pun / keempatnya kosong ditolak. */
export function rmeSoapSaveError(values: SoapEditorValues): string | null {
  if (SOAP_FIELDS.some(({ key }) => values[key].overLimit)) {
    return `Isi SOAP terlalu panjang — kurangi isi pada kolom yang melebihi ${ASSESSMENT_MAX_LENGTH} karakter.`;
  }
  if (SOAP_FIELDS.every(({ key }) => values[key].empty)) {
    return "Tulis minimal satu kolom SOAP terlebih dahulu.";
  }
  return null;
}

/** [SA-SIMRS-0039 §2.2] Seed per-field dari fieldnya sendiri (tanpa gabung chiefComplaint). */
export function rmeSoapSeeds(record?: MedicalRecord): SoapEditorSeeds {
  return {
    subjective: sanitizeAssessmentHtml(record?.subjective),
    objective: sanitizeAssessmentHtml(record?.objective),
    assessment: sanitizeAssessmentHtml(record?.assessment),
    plan: sanitizeAssessmentHtml(record?.plan)
  };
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

/**
 * [SA-SIMRS-0039 §4] Satu komponen baca per-field (dipakai ulang 4×).
 * SATU-SATUNYA sink HTML di seluruh `apps/frontend-vite/src`,
 * selalu dari `sanitizeAssessmentHtml(value)` per kolom.
 */
function RmeSoapReadField({ label, value }: { label: string; value: string | null | undefined }) {
  const safeHtml = sanitizeAssessmentHtml(value);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {safeHtml ? (
        <div
          className="rme-assessment-content whitespace-pre-wrap text-sm [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:text-base [&_h2]:font-semibold [&_p]:my-1"
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
      ) : (
        <p className="text-sm">—</p>
      )}
    </div>
  );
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
  editorValues,
  editorSeeds,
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
  editorValues: SoapEditorValues;
  editorSeeds: SoapEditorSeeds;
  editorKey: string;
  onEditorChange: (field: SoapField, value: AssessmentEditorValue) => void;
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

  // [sec_simrs_0039 putusan #2] Nilai tersimpan non-kosong yang dikosongkan di editor
  // TIDAK dihapus BE (merge no-op) — tampilkan indikator jujur per kolom.
  const savedHasText = (field: SoapField) =>
    Boolean(record && sanitizeAssessmentHtml(record[field]));
  const allEmpty = SOAP_FIELDS.every(({ key }) => editorValues[key].empty);
  const anyOverLimit = SOAP_FIELDS.some(({ key }) => editorValues[key].overLimit);

  const editorBlock = (submitLabel: string, onSubmit: () => void, pending: boolean) => (
    <div className="space-y-3">
      {SOAP_FIELDS.map(({ key, label }) => (
        <div className="space-y-2" key={key}>
          <label className="text-xs font-medium" htmlFor={`rme-${key}`}>{label}</label>
          <Suspense fallback={<Input disabled placeholder={`Memuat editor ${label}…`} />}>
            <AssessmentEditor
              key={`${editorKey}-${key}`}
              disabled={pending}
              initialHtml={editorSeeds[key]}
              onChange={(value) => onEditorChange(key, value)}
            />
          </Suspense>
          {editorValues[key].empty && savedHasText(key) ? (
            <p role="status" className="text-xs text-muted-foreground">
              Kolom dikosongkan di form; nilai tersimpan tidak dihapus dan tetap tampil di blok baca.
            </p>
          ) : null}
          {editorValues[key].overLimit ? (
            <p role="alert" className="text-xs text-destructive">
              Isi {label} terlalu panjang — maksimal {ASSESSMENT_MAX_LENGTH} karakter.
            </p>
          ) : null}
        </div>
      ))}
      {allEmpty && !anyOverLimit ? (
        <p role="alert" className="text-xs text-destructive">
          Tulis minimal satu kolom SOAP terlebih dahulu.
        </p>
      ) : null}
      {anyOverLimit ? (
        <p role="alert" className="text-xs text-destructive">
          Isi SOAP terlalu panjang — kurangi isi pada kolom yang melebihi {ASSESSMENT_MAX_LENGTH} karakter.
        </p>
      ) : null}
      <Button disabled={pending || allEmpty || anyOverLimit} onClick={onSubmit}>
        {pending ? "Menyimpan…" : submitLabel}
      </Button>
    </div>
  );

  // [SA-SIMRS-0039 §2.1/§4] chiefComplaint lama = baris baca React-escape, bukan input.
  const rawChief = String(record?.chiefComplaint ?? "");
  const chiefComplaint = rawChief.trim() ? rawChief : "";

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
            {chiefComplaint ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Keluhan utama</p>
                <p className="whitespace-pre-wrap text-sm">{chiefComplaint}</p>
              </div>
            ) : null}
            <div className="space-y-3">
              {SOAP_FIELDS.map(({ key, label }) => (
                <RmeSoapReadField key={key} label={label} value={record[key]} />
              ))}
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
  const [editorValues, setEditorValues] = useState<SoapEditorValues>(emptySoapEditorValues);
  const [editorSeeds, setEditorSeeds] = useState<SoapEditorSeeds>(() => rmeSoapSeeds(record));
  const [hydratedFor, setHydratedFor] = useState<string | null>(record?.id ?? null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Hydration sekali per record id (pola closure): jangan menimpa ketikan saat
  // query di-invalidate; remount editor hanya saat berpindah record.
  useEffect(() => {
    if (!record || hydratedFor === record.id) return;
    setEditorSeeds(rmeSoapSeeds(record));
    setEditorValues(emptySoapEditorValues());
    setHydratedFor(record.id);
  }, [record, hydratedFor]);

  const onEditorChange = (field: SoapField, value: AssessmentEditorValue) => {
    setEditorValues((prev) => ({ ...prev, [field]: value }));
  };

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
    mutationFn: () => createMedicalRecord(visitId, rmeSoapPayload(editorValues)),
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
    mutationFn: () => updateMedicalRecord(record!.id, rmeSoapPayload(editorValues)),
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
    const reason = rmeSoapSaveError(editorValues);
    if (reason) {
      toast.error(reason);
      return;
    }
    create.mutate();
  };
  const handleSave = () => {
    const reason = rmeSoapSaveError(editorValues);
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
      editorSeeds={editorSeeds}
      editorValues={editorValues}
      finalizePending={finalize.isPending}
      inlineError={inlineError}
      loadError={rme.error}
      loading={rme.isLoading}
      notFound={axios.isAxiosError(rme.error) && rme.error.response?.status === 404}
      onEditorChange={onEditorChange}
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

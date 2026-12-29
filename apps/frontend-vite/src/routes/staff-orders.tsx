/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/staff/orders/page.tsx
 * @description [F3 / AC-1..4] SATU layar order: Lab · Radio · Konsultasi · Tindakan.
 * Order dari Rajal/IGD/Ranap dibuat lewat satu pintu; jalur asal berasal dari Visit.
 * Tindakan IGD = tipe MEDICAL_ACTION pada Visit IGD (tanpa jalur kedua).
 * Tarif DITAHAN — tidak ada field harga di UI. NOL auth/login lokal.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "@/components/shared/feedback";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createClinicalOrder,
  createMedicalAction,
  getApiErrorMessage,
  listClinicalOrders,
  listMedicalActions,
  respondConsultation,
  setClinicalOrderStatus,
  setMedicalActionActive,
  type F3CatalogItem,
  type F3Order,
  type F3OrderStatus,
  type F3OrderType
} from "@/lib/f3-api";
import { listDoctors, listVisits } from "@/lib/simrs-api";
import type { VisitJalur } from "@/lib/types";

const TYPES: { value: F3OrderType; label: string }[] = [
  { value: "LABORATORY", label: "Laboratorium" },
  { value: "RADIOLOGY", label: "Radiologi" },
  { value: "CONSULTATION", label: "Konsultasi" },
  { value: "MEDICAL_ACTION", label: "Tindakan Medis" }
];

const JALUR: VisitJalur[] = ["RAJAL", "IGD", "RANAP"];

function describe(order: F3Order): string {
  if (order.laboratoryOrder) return `Lab · ${order.laboratoryOrder.testType}`;
  if (order.radiologyOrder) return `Radio · ${order.radiologyOrder.examType}`;
  if (order.consultation) {
    const name = order.consultation.specialist?.name ?? "spesialis belum ditetapkan";
    return `Konsultasi · ${name}`;
  }
  if (order.medicalActionExecution) return `Tindakan · ${order.medicalActionExecution.action.name}`;
  return order.type;
}

const selectClass = "h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function ClinicalOrdersPage() {
  const qc = useQueryClient();
  const [type, setType] = useState<F3OrderType>("LABORATORY");
  const [filterJalur, setFilterJalur] = useState<VisitJalur | "">("");
  const [form, setForm] = useState({
    visitId: "",
    doctorId: "",
    testType: "",
    examType: "",
    specialistId: "",
    actionId: "",
    notes: ""
  });
  const [catalogCode, setCatalogCode] = useState("");
  const [catalogName, setCatalogName] = useState("");
  const [responses, setResponses] = useState<Record<string, string>>({});

  const columns: DataTableColumn<F3Order>[] = [
    // [DEV-0043] Cross-link ke halaman detail kunjungan lama dihapus — halaman
    // dormant dihapus total (addendum PM 2026-12-22), tidak ada tujuan valid.
    { id: "number", header: "Nomor", value: (row) => row.number },
    { id: "jalur", header: "Jalur", value: (row) => row.visit.jalur },
    { id: "patient", header: "Pasien", value: (row) => row.visit.patient.name },
    { id: "detail", header: "Detail", value: (row) => describe(row) },
    { id: "status", header: "Status", sortable: true, value: (row) => row.consultation?.status ?? row.status, cell: (row) => <StatusBadge status={row.consultation?.status ?? row.status} /> }
  ];
  const [respondSpecialists, setRespondSpecialists] = useState<Record<string, string>>({});

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f3-orders"] });
    await qc.invalidateQueries({ queryKey: ["f3-catalog"] });
  };

  // [SA-SIMRS-0033 §4] Satu jalur internal untuk semua FE (pintu /visits, bukan /pathways/visits).
  const visits = useQuery({ queryKey: ["f1-visits"], queryFn: () => listVisits({ limit: 100 }) });
  const doctors = useQuery({ queryKey: ["f3-doctors"], queryFn: () => listDoctors({ limit: 100 }) });
  const catalog = useQuery({ queryKey: ["f3-catalog"], queryFn: listMedicalActions });
  const orders = useQuery({
    queryKey: ["f3-orders", type, filterJalur],
    queryFn: () => listClinicalOrders({ type, ...(filterJalur ? { jalur: filterJalur } : {}), limit: 100 })
  });

  const selectedVisit = visits.data?.data?.find((v) => v.id === form.visitId);
  useEffect(() => {
    if (selectedVisit) setForm((f) => ({ ...f, doctorId: f.doctorId || selectedVisit.doctor?.id || "" }));
  }, [selectedVisit]);

  const create = useMutation({
    mutationFn: () =>
      createClinicalOrder({
        type,
        visitId: form.visitId,
        doctorId: form.doctorId,
        notes: form.notes || undefined,
        ...(type === "LABORATORY" ? { testType: form.testType } : {}),
        ...(type === "RADIOLOGY" ? { examType: form.examType } : {}),
        ...(type === "CONSULTATION" ? { specialistId: form.specialistId || undefined } : {}),
        ...(type === "MEDICAL_ACTION" ? { actionId: form.actionId } : {})
      }),
    onSuccess: async () => {
      toast.success("Order tercatat");
      setForm((f) => ({ ...f, testType: "", examType: "", notes: "" }));
      await refresh();
    },
    onError
  });

  const respond = useMutation({
    mutationFn: (id: string) =>
      respondConsultation(id, {
        response: responses[id] ?? "",
        specialistId: respondSpecialists[id] || undefined
      }),
    onSuccess: async () => {
      toast.success("Jawaban konsultasi tersimpan");
      await refresh();
    },
    onError
  });

  const complete = useMutation({
    mutationFn: (id: string) => setClinicalOrderStatus(id, "COMPLETED" as F3OrderStatus),
    onSuccess: async () => {
      toast.success("Status order: selesai");
      await refresh();
    },
    onError
  });

  const addCatalog = useMutation({
    mutationFn: () => createMedicalAction({ code: catalogCode.trim(), name: catalogName.trim() }),
    onSuccess: async () => {
      toast.success("Tindakan ditambahkan ke katalog");
      setCatalogCode("");
      setCatalogName("");
      await refresh();
    },
    onError
  });

  const toggleCatalog = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => setMedicalActionActive(id, isActive),
    onSuccess: async () => {
      toast.success("Katalog tindakan diperbarui");
      await refresh();
    },
    onError
  });

  const canCreate =
    Boolean(form.visitId && form.doctorId) &&
    (type !== "LABORATORY" || Boolean(form.testType.trim())) &&
    (type !== "RADIOLOGY" || Boolean(form.examType.trim())) &&
    (type !== "MEDICAL_ACTION" || Boolean(form.actionId));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Order Bersama"
        description="Nathara SIMRS · satu mekanisme untuk Laboratorium, Radiologi, Konsultasi, dan Tindakan Medis dari Rajal/IGD/Ranap."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Buat order</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <Button
                key={t.value}
                size="sm"
                variant={type === t.value ? "default" : "outline"}
                onClick={() => setType(t.value)}
              >
                {t.label}
              </Button>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label>Kunjungan (jalur asal)</Label>
              <select
                className={selectClass}
                value={form.visitId}
                onChange={(e) => setForm((f) => ({ ...f, visitId: e.target.value, doctorId: "" }))}
              >
                <option value="">— pilih kunjungan —</option>
                {(visits.data?.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.patient?.name ?? "-"} · {v.jalur} · {new Date(v.startedAt).toLocaleDateString("id-ID")}
                  </option>
                ))}
              </select>
              {selectedVisit ? (
                <p className="text-xs text-muted-foreground">
                  Jalur {selectedVisit.jalur} · {selectedVisit.patient?.mrn ?? "-"}
                  {selectedVisit.jalur === "IGD"
                    ? " · Triage IGD wajib tercatat sebelum order (F1 AC-3)"
                    : ""}
                  {selectedVisit.jalur === "RANAP"
                    ? " · Admisi + penempatan bed wajib tercatat sebelum order (F1 AC-4)"
                    : ""}
                </p>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label>Dokter peminta / pelaksana</Label>
              <select
                className={selectClass}
                value={form.doctorId}
                onChange={(e) => setForm((f) => ({ ...f, doctorId: e.target.value }))}
              >
                <option value="">— pilih dokter —</option>
                {(doctors.data?.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.code ? `(${d.code})` : ""}
                  </option>
                ))}
              </select>
            </div>
            {type === "LABORATORY" ? (
              <div className="space-y-1">
                <Label>Jenis pemeriksaan lab</Label>
                <Input
                  value={form.testType}
                  onChange={(e) => setForm((f) => ({ ...f, testType: e.target.value }))}
                  placeholder="mis. Darah lengkap"
                />
              </div>
            ) : null}
            {type === "RADIOLOGY" ? (
              <div className="space-y-1">
                <Label>Jenis pemeriksaan radiologi</Label>
                <Input
                  value={form.examType}
                  onChange={(e) => setForm((f) => ({ ...f, examType: e.target.value }))}
                  placeholder="mis. Rontgen dada"
                />
              </div>
            ) : null}
            {type === "CONSULTATION" ? (
              <div className="space-y-1">
                <Label>Dokter spesialis (opsional saat permintaan)</Label>
                <select
                  className={selectClass}
                  value={form.specialistId}
                  onChange={(e) => setForm((f) => ({ ...f, specialistId: e.target.value }))}
                >
                  <option value="">— tentukan saat menjawab —</option>
                  {(doctors.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} {d.specialty ? `· ${d.specialty}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {type === "MEDICAL_ACTION" ? (
              <div className="space-y-1">
                <Label>Tindakan dari katalog</Label>
                <select
                  className={selectClass}
                  value={form.actionId}
                  onChange={(e) => setForm((f) => ({ ...f, actionId: e.target.value }))}
                >
                  <option value="">— pilih tindakan —</option>
                  {(catalog.data ?? [])
                    .filter((a) => a.isActive)
                    .map((a: F3CatalogItem) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                </select>
                <p className="text-xs text-muted-foreground">Berlaku juga untuk Tindakan IGD — tanpa jalur kedua. Tarif DITAHAN.</p>
              </div>
            ) : null}
          </div>

          <div className="space-y-1">
            <Label>Catatan (opsional)</Label>
            <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <Button onClick={() => create.mutate()} disabled={create.isPending || !canCreate}>
            Buat order
          </Button>
        </CardContent>
      </Card>

      {type === "MEDICAL_ACTION" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Katalog tindakan minimal</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input value={catalogCode} onChange={(e) => setCatalogCode(e.target.value)} placeholder="Kode tindakan" />
              <Input value={catalogName} onChange={(e) => setCatalogName(e.target.value)} placeholder="Nama tindakan" />
            </div>
            <Button
              onClick={() => addCatalog.mutate()}
              disabled={addCatalog.isPending || !catalogCode.trim() || !catalogName.trim()}
            >
              Tambah ke katalog
            </Button>
            {(catalog.data ?? []).map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-md bg-muted p-2 text-sm">
                <span>
                  {a.code} · {a.name}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => toggleCatalog.mutate({ id: a.id, isActive: !a.isActive })}
                >
                  {a.isActive ? "Nonaktifkan" : "Aktifkan"}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar order</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select
              className="h-9 w-40 rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={filterJalur}
              onChange={(e) => setFilterJalur(e.target.value as VisitJalur | "")}
            >
              <option value="">Semua jalur</option>
              {JALUR.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
            <span className="self-center text-xs text-muted-foreground">
              Total: {orders.data?.meta.total ?? 0}
            </span>
          </div>
          <DataTable
            columns={columns}
            data={orders.data?.data ?? []}
            emptyMessage="Belum ada order pada filter ini."
            error={orders.isError ? getApiErrorMessage(orders.error) : null}
            getRowId={(row) => row.id}
            loading={orders.isLoading}
            onRetry={() => { void orders.refetch(); }}
            rowActions={(row) => (
              <div className="flex flex-wrap justify-end gap-2">
                {row.consultation?.status === "REQUESTED" ? (
                  <>
                    <select
                      aria-label="Spesialis dari permintaan"
                      className="h-8 w-40 rounded-control border border-input bg-background px-1 text-xs text-foreground hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onChange={(event) => setRespondSpecialists((state) => ({ ...state, [row.id]: event.target.value }))}
                      value={respondSpecialists[row.id] ?? ""}
                    >
                      <option value="">Spesialis dari permintaan</option>
                      {(doctors.data?.data ?? []).map((doctor) => (
                        <option key={doctor.id} value={doctor.id}>{doctor.name}</option>
                      ))}
                    </select>
                    <Input
                      className="h-8 w-44"
                      onChange={(event) => setResponses((state) => ({ ...state, [row.id]: event.target.value }))}
                      placeholder="Jawaban spesialis"
                      value={responses[row.id] ?? ""}
                    />
                    <Button
                      disabled={respond.isPending || !(responses[row.id] ?? "").trim()}
                      onClick={() => respond.mutate(row.id)}
                      size="sm"
                    >
                      Jawab
                    </Button>
                  </>
                ) : null}
                {row.type !== "CONSULTATION" && row.status !== "COMPLETED" && row.status !== "CANCELLED" ? (
                  <Button
                    disabled={complete.isPending}
                    onClick={() => complete.mutate(row.id)}
                    size="sm"
                    variant="outline"
                  >
                    Selesai
                  </Button>
                ) : null}
              </div>
            )}
            searchable={false}
          />
        </CardContent>
      </Card>
    </div>
  );
}

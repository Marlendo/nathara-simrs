"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/visits/page.tsx
 * @description [F1] Daftar kunjungan operasional — filter per jalur Rajal/IGD/Ranap (AC-1, AC-5).
 * Nathara SIMRS. Login lokal/signup/portal pasien NON-AKTIF (sesi SSO httpOnly).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "@/components/shared/feedback";

import { PageHeader } from "@/components/shared/page";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createPathwayVisit,
  getApiErrorMessage,
  listPathwayVisits,
  type F1Visit,
  type VisitJalur
} from "@/lib/f1-api";
import { guarantorLabel, listGuarantors } from "@/lib/guarantors-api";
import { listDoctors, listPatients } from "@/lib/simrs-api";

const JALUR: VisitJalur[] = ["RAJAL", "IGD", "RANAP"];
const LABEL: Record<VisitJalur, string> = { RAJAL: "Rawat Jalan", IGD: "IGD", RANAP: "Rawat Inap" };

export default function F1VisitsPage() {
  const qc = useQueryClient();
  const [jalur, setJalur] = useState<VisitJalur | "">("");
  const [q, setQ] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    patientId: "", doctorId: "", jalur: "RAJAL" as VisitJalur, complaint: "", guarantorId: ""
  });

  const visits = useQuery({
    queryKey: ["f1-visits", { jalur, q }],
    queryFn: () => listPathwayVisits({ ...(jalur ? { jalur } : {}), page: 1, limit: 20, q: q || undefined })
  });

  const patients = useQuery({ queryKey: ["f1-patients"], queryFn: () => listPatients({ page: 1, limit: 100 }), enabled: showForm });
  const doctors = useQuery({ queryKey: ["f1-doctors"], queryFn: () => listDoctors({ page: 1, limit: 100 }), enabled: showForm });
  // [F2 / AC-2] Penjamin opsional saat pendaftaran; kosong = UMUM/MANDIRI.
  const guarantors = useQuery({ queryKey: ["f2-guarantors"], queryFn: listGuarantors, enabled: showForm });

  const create = useMutation({
    mutationFn: () =>
      createPathwayVisit({
        patientId: form.patientId,
        doctorId: form.doctorId,
        jalur: form.jalur,
        ...(form.complaint ? { complaint: form.complaint } : {}),
        ...(form.guarantorId ? { guarantorId: form.guarantorId } : {})
      }),
    onSuccess: async () => {
      toast.success("Kunjungan dibuat — record jalur otomatis tersedia");
      setShowForm(false);
      setForm({ patientId: "", doctorId: "", jalur: "RAJAL", complaint: "", guarantorId: "" });
      await qc.invalidateQueries({ queryKey: ["f1-visits"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const total = useMemo(() => visits.data?.meta.total ?? 0, [visits.data]);

  const columns = useMemo<DataTableColumn<F1Visit>[]>(
    () => [
      { id: "mrn", header: "No. RM", cell: (row) => <span className="font-mono text-xs">{row.patient?.mrn ?? "-"}</span> },
      { id: "patient", header: "Pasien", value: (row) => row.patient?.name ?? "", cell: (row) => <span className="font-medium">{row.patient?.name ?? "-"}</span> },
      { id: "jalur", header: "Jalur", value: (row) => LABEL[row.jalur] ?? row.jalur, cell: (row) => <StatusBadge status={row.jalur === "RAJAL" ? "INFO" : row.jalur === "IGD" ? "WARNING" : "BARU"} label={LABEL[row.jalur] ?? row.jalur} /> },
      { id: "doctor", header: "Dokter", value: (row) => row.doctor?.name ?? "", cell: (row) => row.doctor?.name ?? "-" },
      { id: "department", header: "Poli", value: (row) => row.department?.name ?? "", cell: (row) => row.department?.name ?? "-" },
      { id: "guarantor", header: "Penjamin", value: (row) => guarantorLabel(row.guarantor), cell: (row) => guarantorLabel(row.guarantor) },
      { id: "startedAt", header: "Mulai", sortable: true, value: (row) => row.startedAt, cell: (row) => new Date(row.startedAt).toLocaleString("id-ID") }
    ],
    []
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kunjungan — 3 Jalur"
        description="Nathara SIMRS · Rajal, IGD, dan Ranap dengan asesmen/triage/penempatan relasional."
        action={<Button onClick={() => setShowForm((v) => !v)}>{showForm ? "Tutup form" : "Kunjungan baru"}</Button>}
      />

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Buat kunjungan — jalur wajib dipilih</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Pasien</Label>
                <select
                  className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={form.patientId}
                  onChange={(e) => setForm((f) => ({ ...f, patientId: e.target.value }))}
                >
                  <option value="">— pilih pasien —</option>
                  {(patients.data?.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{p.mrn} · {p.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Dokter</Label>
                <select
                  className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={form.doctorId}
                  onChange={(e) => setForm((f) => ({ ...f, doctorId: e.target.value }))}
                >
                  <option value="">— pilih dokter —</option>
                  {(doctors.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>{d.code} · {d.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Jalur layanan (wajib)</Label>
                <select
                  className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={form.jalur}
                  onChange={(e) => setForm((f) => ({ ...f, jalur: e.target.value as VisitJalur }))}
                >
                  {JALUR.map((j) => <option key={j} value={j}>{LABEL[j]}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Keluhan</Label>
                <Input value={form.complaint} onChange={(e) => setForm((f) => ({ ...f, complaint: e.target.value }))} placeholder="Opsional" />
              </div>
              <div className="space-y-1">
                <Label>Penjamin (opsional)</Label>
                <select
                  className="h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={form.guarantorId}
                  onChange={(e) => setForm((f) => ({ ...f, guarantorId: e.target.value }))}
                >
                  <option value="">UMUM/MANDIRI (tanpa penjamin)</option>
                  {(guarantors.data ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.code} · {g.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <Button
              onClick={() => create.mutate()}
              disabled={create.isPending || !form.patientId || !form.doctorId}
            >
              Simpan kunjungan
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row">
            <select
              className="h-9 rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={jalur}
              onChange={(e) => setJalur(e.target.value as VisitJalur | "")}
            >
              <option value="">Semua jalur</option>
              {JALUR.map((j) => <option key={j} value={j}>{LABEL[j]}</option>)}
            </select>
            <Input placeholder="Cari pasien/dokter…" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button variant="secondary" onClick={() => visits.refetch()} disabled={visits.isFetching}>Muat ulang</Button>
            <span className="self-center text-xs text-muted-foreground">{total} kunjungan</span>
          </div>

          <DataTable
            columns={columns}
            data={visits.data?.data ?? []}
            emptyMessage="Belum ada kunjungan untuk filter ini."
            error={visits.isError ? getApiErrorMessage(visits.error) : null}
            getRowId={(row) => row.id}
            loading={visits.isLoading}
            onRetry={() => { void visits.refetch(); }}
            rowActions={(row) => (
              <Button asChild size="sm" variant="outline">
                <Link href={`/hospital-admin/visits/${row.id}`}>Detail</Link>
              </Button>
            )}
            searchable={false}
          />
        </CardContent>
      </Card>
    </div>
  );
}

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
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  createPathwayVisit,
  getApiErrorMessage,
  listPathwayVisits,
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
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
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
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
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
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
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
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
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
              className="h-9 rounded-md border bg-background px-2 text-sm"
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

          {visits.isLoading ? <LoadingBlock label="Memuat kunjungan…" /> : null}
          {visits.isError ? <ErrorBlock message={getApiErrorMessage(visits.error)} onRetry={() => visits.refetch()} /> : null}
          {visits.data?.data.length === 0 ? <EmptyBlock message="Belum ada kunjungan untuk filter ini" /> : null}

          {visits.data && visits.data.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. RM</TableHead>
                  <TableHead>Pasien</TableHead>
                  <TableHead>Jalur</TableHead>
                  <TableHead>Dokter</TableHead>
                  <TableHead>Poli</TableHead>
                  <TableHead>Penjamin</TableHead>
                  <TableHead>Mulai</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(visits.data.data ?? []).map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono text-xs">{v.patient?.mrn ?? "-"}</TableCell>
                    <TableCell>{v.patient?.name ?? "-"}</TableCell>
                    <TableCell><Badge variant="default">{LABEL[v.jalur] ?? v.jalur}</Badge></TableCell>
                    <TableCell>{v.doctor?.name ?? "-"}</TableCell>
                    <TableCell>{v.department?.name ?? "-"}</TableCell>
                    <TableCell>{guarantorLabel(v.guarantor)}</TableCell>
                    <TableCell className="text-xs">{new Date(v.startedAt).toLocaleString("id-ID")}</TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/hospital-admin/visits/${v.id}`}>Detail</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * @file dashboard-visits.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visits.tsx
 * @description [SA-SIMRS-0033] Daftar kunjungan operasional Nathara SIMRS —
 * filter jalur RAJAL/IGD/RANAP + cari pasien/dokter + modal buat kunjungan.
 * Pintu internal `/visits` (bukan `/pathways/visits`); gating aksi `visits.write`,
 * D1: tanpa dropdown penjamin (kunjungan baru UMUM/MANDIRI).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, toast } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { guarantorLabel } from "@/lib/guarantors-api";
import { listDepartments } from "@/lib/hospital-admin-api";
import { Link } from "@/lib/navigation";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import { createVisit, getApiErrorMessage as getApiError, listDoctors, listPatients, listVisits } from "@/lib/simrs-api";
import type { Visit, VisitJalur } from "@/lib/types";
import { formatJakartaDateTime } from "@/lib/waktu-jakarta";

type VisitForm = { patientId: string; departmentId: string; doctorId: string; jalur: VisitJalur; complaint: string };
type VisitSubmitStatus = "idle" | "loading" | "success" | "error";

const JALUR: VisitJalur[] = ["RAJAL", "IGD", "RANAP"];
const LABEL: Record<VisitJalur, string> = { RAJAL: "Rawat Jalan", IGD: "IGD", RANAP: "Rawat Inap" };
const EMPTY_FORM: VisitForm = { patientId: "", departmentId: "", doctorId: "", jalur: "RAJAL", complaint: "" };
const selectClass =
  "h-9 w-full rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function DashboardVisitsPage() {
  const qc = useQueryClient();
  const [jalur, setJalur] = useState<VisitJalur | "">("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<VisitForm>(EMPTY_FORM);
  const [submitStatus, setSubmitStatus] = useState<VisitSubmitStatus>("idle");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write");
  const canReadDepartments = hasPermission(profile.data ?? { permissions: [], roles: [] }, "departments.read");

  const visits = useQuery({
    queryKey: ["dashboard-visits", { jalur, q }],
    queryFn: () => listVisits({ ...(jalur ? { jalur } : {}), page: 1, limit: 20, q: q || undefined })
  });

  const patients = useQuery({
    queryKey: ["dashboard-visits", "patients"],
    queryFn: () => listPatients({ page: 1, limit: 100 }),
    enabled: open && canWrite
  });
  // Graceful: tanpa departments.read / error query, tujuan ditentukan otomatis dari dokter (D2: grant departments.read).
  const departments = useQuery({
    queryKey: ["dashboard-visits", "departments"],
    queryFn: listDepartments,
    enabled: open && canWrite && canReadDepartments,
    retry: false
  });
  const showDepartmentField = canReadDepartments && !departments.isError;
  const doctors = useQuery({
    queryKey: ["dashboard-visits", "doctors", form.departmentId],
    queryFn: () => listDoctors({ page: 1, limit: 100, departmentId: form.departmentId || undefined }),
    enabled: open && canWrite
  });

  const resetFields = () => {
    setForm(EMPTY_FORM);
    setSubmitStatus("idle");
    setSubmitError(null);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    resetFields();
  };

  const create = useMutation({
    mutationFn: () =>
      createVisit({
        patientId: form.patientId,
        doctorId: form.doctorId,
        ...(form.departmentId ? { departmentId: form.departmentId } : {}),
        jalur: form.jalur,
        ...(form.complaint.trim() ? { complaint: form.complaint.trim() } : {})
      }),
    onMutate: () => {
      setSubmitStatus("loading");
      setSubmitError(null);
    },
    onSuccess: async () => {
      setSubmitStatus("success");
      toast.success("Kunjungan dibuat — record jalur otomatis tersedia");
      setForm(EMPTY_FORM);
      setSubmitError(null);
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ["dashboard-visits"] });
    },
    onError: (error) => {
      setSubmitStatus("error");
      setSubmitError(getApiError(error));
    }
  });

  const canSubmit = submitStatus !== "loading" && Boolean(form.patientId && form.doctorId && form.jalur);
  const total = useMemo(() => visits.data?.meta.total ?? 0, [visits.data]);

  const columns = useMemo<DataTableColumn<Visit>[]>(
    () => [
      {
        id: "mrn",
        header: "No. RM",
        cell: (row) => <span className="font-mono text-xs">{row.patient?.mrn ?? "-"}</span>
      },
      {
        id: "patient",
        header: "Pasien",
        value: (row) => row.patient?.name ?? "",
        cell: (row) => <span className="font-medium">{row.patient?.name ?? "-"}</span>
      },
      {
        id: "jalur",
        header: "Jalur",
        value: (row) => (row.jalur ? LABEL[row.jalur] ?? row.jalur : ""),
        cell: (row) => (
          <StatusBadge
            status={row.jalur === "RAJAL" ? "INFO" : row.jalur === "IGD" ? "WARNING" : "BARU"}
            label={row.jalur ? LABEL[row.jalur] ?? row.jalur : "-"}
          />
        )
      },
      {
        id: "doctor",
        header: "Dokter",
        value: (row) => row.doctor?.name ?? "",
        cell: (row) => row.doctor?.name ?? "-"
      },
      {
        id: "department",
        header: "Poli",
        value: (row) => row.department?.name ?? "",
        cell: (row) => row.department?.name ?? "-"
      },
      {
        id: "guarantor",
        header: "Penjamin",
        value: (row) => guarantorLabel(row.guarantor),
        cell: (row) => guarantorLabel(row.guarantor)
      },
      {
        id: "startedAt",
        header: "Mulai",
        sortable: true,
        value: (row) => row.startedAt,
        cell: (row) => formatJakartaDateTime(row.startedAt)
      }
    ],
    []
  );

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <PageContainer>
        <PageHeader
          title="Kunjungan — 3 Jalur"
          description="Nathara SIMRS · Rajal, IGD, dan Ranap dengan asesmen/triage/admisi relasional."
          action={canWrite ? <Button onClick={() => handleOpenChange(true)}>Tambah kunjungan</Button> : null}
        />

        {!profile.isLoading && !canWrite ? (
          <p className="rounded-card bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
            Anda dapat melihat kunjungan. Pembuatan kunjungan hanya untuk Dokter/Perawat.
          </p>
        ) : null}

        <DialogContent className="max-w-2xl" closeDisabled={submitStatus === "loading"}>
          <DialogHeader>
            <DialogTitle>Tambah Kunjungan</DialogTitle>
            <DialogDescription>
              Pilih pasien, dokter, dan jalur layanan (RAJAL/IGD/RANAP) untuk membuat kunjungan baru.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) create.mutate();
            }}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Pasien</Label>
                <select
                  className={selectClass}
                  value={form.patientId}
                  onChange={(e) => setForm((f) => ({ ...f, patientId: e.target.value }))}
                >
                  <option value="">— pilih pasien —</option>
                  {(patients.data?.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.mrn} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {showDepartmentField ? (
                <div className="space-y-1">
                  <Label>Departemen / Poli</Label>
                  <select
                    className={selectClass}
                    value={form.departmentId}
                    onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value, doctorId: "" }))}
                  >
                    <option value="">— tujuan otomatis (dari dokter) —</option>
                    {(departments.data ?? []).map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.code} · {dept.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground md:col-span-2">
                  Tujuan ditentukan otomatis dari dokter yang dipilih.
                </div>
              )}
              {departments.isError ? (
                <p className="text-xs text-destructive md:col-span-2">
                  Gagal memuat departemen: {getApiError(departments.error)}
                </p>
              ) : null}
              {doctors.isError ? (
                <p className="text-xs text-destructive md:col-span-2">
                  Gagal memuat dokter: {getApiError(doctors.error)}
                </p>
              ) : !doctors.isLoading && (doctors.data?.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground md:col-span-2">
                  {form.departmentId
                    ? "Tidak ada dokter untuk departemen ini"
                    : "Tidak ada dokter tersedia"}
                </p>
              ) : null}
              <div className="space-y-1">
                <Label>Dokter</Label>
                <select
                  className={selectClass}
                  value={form.doctorId}
                  onChange={(e) => setForm((f) => ({ ...f, doctorId: e.target.value }))}
                >
                  <option value="">— pilih dokter —</option>
                  {(doctors.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} · {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Jalur layanan (wajib)</Label>
                <select
                  className={selectClass}
                  value={form.jalur}
                  onChange={(e) => setForm((f) => ({ ...f, jalur: e.target.value as VisitJalur }))}
                >
                  {JALUR.map((j) => (
                    <option key={j} value={j}>
                      {LABEL[j]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Keluhan</Label>
                <Input
                  value={form.complaint}
                  onChange={(e) => setForm((f) => ({ ...f, complaint: e.target.value }))}
                  placeholder="Opsional"
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              [D1] Kunjungan baru tercatat tanpa penjamin (UMUM/MANDIRI); pilihan penjamin tidak tersedia di v1.
            </p>
            {submitStatus === "error" && submitError ? (
              <p className="rounded-control bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
                {submitError}
              </p>
            ) : null}
            <DialogFooter>
              <DialogClose asChild>
                <Button disabled={submitStatus === "loading"} type="button" variant="secondary">
                  Batal
                </Button>
              </DialogClose>
              <Button disabled={!canSubmit} type="submit">
                {submitStatus === "loading" ? "Menyimpan…" : "Simpan kunjungan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-col gap-3 sm:flex-row">
              <select
                className="h-9 rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={jalur}
                onChange={(e) => setJalur(e.target.value as VisitJalur | "")}
              >
                <option value="">Semua jalur</option>
                {JALUR.map((j) => (
                  <option key={j} value={j}>
                    {LABEL[j]}
                  </option>
                ))}
              </select>
              <Input placeholder="Cari pasien/dokter…" value={q} onChange={(e) => setQ(e.target.value)} />
              <Button variant="secondary" onClick={() => visits.refetch()} disabled={visits.isFetching}>
                Muat ulang
              </Button>
              <span className="self-center text-xs text-muted-foreground">{total} kunjungan</span>
            </div>

            <DataTable
              columns={columns}
              data={visits.data?.data ?? []}
              emptyMessage="Belum ada kunjungan untuk filter ini."
              error={visits.isError ? getApiError(visits.error) : null}
              getRowId={(row) => row.id}
              loading={visits.isLoading}
              onRetry={() => {
                void visits.refetch();
              }}
              rowActions={(row) => (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/dashboard/visits/${row.id}`}>Detail</Link>
                </Button>
              )}
              searchable={false}
            />
          </CardContent>
        </Card>
      </PageContainer>
    </Dialog>
  );
}

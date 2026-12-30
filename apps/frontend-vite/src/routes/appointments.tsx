/**
 * @file appointments.tsx
 * @path apps/frontend-vite/src/routes/appointments.tsx
 * @description Jadwal konsultasi pasien — Nathara SIMRS.
 *   UAT 28 Des 2026: edit/reschedule via PUT /appointments/:id, WIB konsisten
 *   (kirim +07:00, tampil WIB), gating `appointments.write` (F-03).
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { FormField, FormSection } from "@/components/shared/form";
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
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listDepartments } from "@/lib/hospital-admin-api";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import {
  createAppointment,
  getApiErrorMessage,
  listAppointments,
  listDoctors,
  listPatients,
  setAppointmentStatus,
  updateAppointment
} from "@/lib/simrs-api";
import type { Appointment, AppointmentStatus } from "@/lib/types";
import { formatJakartaDateTime, jakartaInputValue, localInputToJakartaIso } from "@/lib/waktu-jakarta";

const appointmentSchema = z.object({
  patientId: z.string().min(1, "Pasien wajib dipilih"),
  departmentId: z.string().optional(),
  doctorId: z.string().min(1, "Dokter wajib dipilih"),
  scheduledAt: z.string().min(1, "Tanggal wajib diisi"),
  notes: z.string().optional()
});

type AppointmentFormValues = z.infer<typeof appointmentSchema>;

const NONE_DEPARTMENT_VALUE = "__none__";

export default function AppointmentsPage() {
  const [q, setQ] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "appointments.write");
  const canReadDepartments = hasPermission(profile.data ?? { permissions: [], roles: [] }, "departments.read");

  const appointments = useQuery({
    queryKey: ["appointments", q],
    queryFn: () => listAppointments({ page: 1, limit: 50, q: q || undefined })
  });
  // limit <= 100 (PaginationQueryDto @Max(100)).
  const patients = useQuery({
    queryKey: ["appointments", "patients-options"],
    queryFn: () => listPatients({ page: 1, limit: 100 })
  });
  // Graceful: tanpa departments.read / error query, tujuan otomatis dari dokter (D2: grant departments.read).
  const departments = useQuery({
    queryKey: ["appointments", "departments-options"],
    queryFn: listDepartments,
    enabled: canReadDepartments,
    retry: false
  });
  const showDepartmentField = canReadDepartments && !departments.isError;

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentSchema),
    defaultValues: { patientId: "", departmentId: "", doctorId: "", scheduledAt: "", notes: "" }
  });

  const selectedDepartmentId = form.watch("departmentId") || "";
  const doctors = useQuery({
    queryKey: ["appointments", "doctors-options", selectedDepartmentId],
    queryFn: () => listDoctors({ page: 1, limit: 100, departmentId: selectedDepartmentId || undefined })
  });

  const invalidateFlow = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["appointments"] }),
      qc.invalidateQueries({ queryKey: ["queues-dashboard"] }),
      qc.invalidateQueries({ queryKey: ["dashboard-visits"] })
    ]);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(null);
    form.reset({ patientId: "", departmentId: "", doctorId: "", scheduledAt: "", notes: "" });
  };

  const openCreate = () => {
    setEditing(null);
    form.reset({ patientId: "", departmentId: "", doctorId: "", scheduledAt: "", notes: "" });
    setDialogOpen(true);
  };

  const openEdit = (row: Appointment) => {
    setEditing(row);
    form.reset({
      patientId: row.patientId,
      departmentId: row.departmentId ?? "",
      doctorId: row.doctorId,
      scheduledAt: jakartaInputValue(row.scheduledAt),
      notes: row.notes ?? ""
    });
    setDialogOpen(true);
  };

  const save = useMutation({
    mutationFn: (values: AppointmentFormValues) => {
      const payload = {
        patientId: values.patientId,
        doctorId: values.doctorId,
        ...(values.departmentId ? { departmentId: values.departmentId } : {}),
        scheduledAt: localInputToJakartaIso(values.scheduledAt),
        notes: values.notes
      };
      return editing ? updateAppointment(editing.id, payload) : createAppointment(payload);
    },
    onSuccess: async (result) => {
      toast.success(
        editing
          ? "Jadwal berhasil diperbarui"
          : `Jadwal berhasil dibuat — No. antrean ${result.queue?.number ?? "-"}`
      );
      closeDialog();
      await invalidateFlow();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) => setAppointmentStatus(id, status),
    onSuccess: async (_result, variables) => {
      toast.success(
        variables.status === "CHECKED_IN"
          ? "Pasien ditandai datang — kunjungan otomatis dibuat (RAJAL)"
          : "Status jadwal berhasil diperbarui"
      );
      await invalidateFlow();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const columns = useMemo<DataTableColumn<Appointment>[]>(
    () => [
      {
        id: "scheduledAt",
        header: "Jadwal (WIB)",
        sortable: true,
        value: (row) => row.scheduledAt,
        cell: (row) => formatJakartaDateTime(row.scheduledAt)
      },
      {
        id: "patient",
        header: "Pasien",
        value: (row) => row.patient?.name ?? "",
        cell: (row) => (
          <div>
            <span className="font-medium">{row.patient?.name ?? "-"}</span>
            <span className="block text-xs text-muted-foreground">{row.patient?.mrn ?? "-"}</span>
          </div>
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
        header: "Tujuan",
        value: (row) => row.department?.name ?? "",
        cell: (row) => row.department?.name ?? "-"
      },
      {
        id: "status",
        header: "Status",
        sortable: true,
        value: (row) => row.status,
        cell: (row) => <StatusBadge status={row.status} />
      }
    ],
    []
  );

  return (
    <Dialog onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())} open={dialogOpen}>
      <PageContainer>
        <PageHeader
          action={
            canWrite ? (
              <Button onClick={openCreate}>Tambah Janji Temu</Button>
            ) : (
              <span className="text-sm text-muted-foreground">Anda hanya dapat melihat jadwal.</span>
            )
          }
          description="Kelola jadwal konsultasi pasien dengan dokter (WIB)."
          title="Jadwal Berobat"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit / Reschedule Janji Temu" : "Tambah Janji Temu"}</DialogTitle>
            <DialogDescription>
              {editing ? "Ubah jadwal atau dokter; waktu diisi dalam WIB (Asia/Jakarta)." : "Buat jadwal konsultasi pasien dengan dokter (WIB)."}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              className="grid gap-4 md:grid-cols-2"
              onSubmit={form.handleSubmit((values) => save.mutate(values))}
            >
              <FormSection title="Data jadwal" columns={2} className="md:col-span-2">
                <FormField control={form.control} name="patientId" label="Pasien" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="patient">
                        <SelectValue placeholder="Pilih pasien" />
                      </SelectTrigger>
                      <SelectContent>
                        {(patients.data?.data ?? []).map((patient) => (
                          <SelectItem key={patient.id} value={patient.id}>
                            {patient.mrn} — {patient.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                {showDepartmentField ? (
                  <FormField control={form.control} name="departmentId" label="Departemen / Poli">
                    {(field) => (
                      <Select
                        value={field.value || NONE_DEPARTMENT_VALUE}
                        onValueChange={(value) => {
                          field.onChange(value === NONE_DEPARTMENT_VALUE ? "" : value);
                          form.setValue("doctorId", "");
                        }}
                      >
                        <SelectTrigger id="appointment-department">
                          <SelectValue placeholder="Pilih tujuan" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_DEPARTMENT_VALUE}>Tujuan otomatis (dari dokter)</SelectItem>
                          {(departments.data ?? []).map((dept) => (
                            <SelectItem key={dept.id} value={dept.id}>
                              {dept.code} — {dept.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                ) : (
                  <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                    Tujuan ditentukan otomatis dari dokter yang dipilih.
                  </div>
                )}
                {departments.isError ? (
                  <p className="text-xs text-destructive md:col-span-2">
                    Gagal memuat departemen: {getApiErrorMessage(departments.error)}
                  </p>
                ) : null}
                {doctors.isError ? (
                  <p className="text-xs text-destructive md:col-span-2">
                    Gagal memuat dokter: {getApiErrorMessage(doctors.error)}
                  </p>
                ) : !doctors.isLoading && (doctors.data?.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground md:col-span-2">
                    {selectedDepartmentId
                      ? "Tidak ada dokter untuk departemen ini"
                      : "Tidak ada dokter tersedia"}
                  </p>
                ) : null}
                <FormField control={form.control} name="doctorId" label="Dokter" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="doctor">
                        <SelectValue placeholder="Pilih dokter" />
                      </SelectTrigger>
                      <SelectContent>
                        {(doctors.data?.data ?? []).map((doctor) => (
                          <SelectItem key={doctor.id} value={doctor.id}>
                            {doctor.code} — {doctor.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={form.control} name="scheduledAt" label="Waktu jadwal (WIB)" required>
                  {(field) => <Input id="scheduledAt" type="datetime-local" {...field} />}
                </FormField>
                <FormField control={form.control} name="notes" label="Catatan">
                  {(field) => (
                    <Input id="notes" {...field} value={field.value ?? ""} placeholder="Catatan opsional" />
                  )}
                </FormField>
              </FormSection>
              <DialogFooter className="md:col-span-2">
                <DialogClose asChild>
                  <Button disabled={save.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={save.isPending} type="submit">
                  {save.isPending ? "Menyimpan…" : editing ? "Simpan perubahan" : "Simpan jadwal"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="appointment-search">Cari jadwal</Label>
                <Input
                  id="appointment-search"
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="Cari pasien atau dokter…"
                  value={q}
                />
              </div>
              <Button
                disabled={appointments.isFetching}
                onClick={() => appointments.refetch()}
                variant="secondary"
              >
                Cari
              </Button>
            </div>

            <DataTable
              columns={columns}
              data={appointments.data?.data ?? []}
              emptyMessage="Belum ada jadwal berobat."
              error={appointments.isError ? getApiErrorMessage(appointments.error) : null}
              getRowId={(row) => row.id}
              loading={appointments.isLoading}
              onRetry={() => { void appointments.refetch(); }}
              rowActions={(row) => (
                <div className="flex flex-wrap justify-end gap-1">
                  {canWrite && row.status !== "COMPLETED" && row.status !== "CANCELLED" ? (
                    <Button onClick={() => openEdit(row)} size="sm" variant="outline">
                      Edit / Reschedule
                    </Button>
                  ) : null}
                  {canWrite && (row.status === "SCHEDULED" || (row.status === "IN_PROGRESS" && !row.visit)) ? (
                    <Button
                      disabled={updateStatus.isPending}
                      onClick={() => updateStatus.mutate({ id: row.id, status: "CHECKED_IN" })}
                      size="sm"
                    >
                      Tandai datang
                    </Button>
                  ) : null}
                  {canWrite && (row.status === "SCHEDULED" || row.status === "IN_PROGRESS") ? (
                    <Button
                      disabled={updateStatus.isPending}
                      onClick={() => updateStatus.mutate({ id: row.id, status: "COMPLETED" })}
                      size="sm"
                      variant="outline"
                    >
                      Selesaikan
                    </Button>
                  ) : null}
                  {canWrite && (row.status === "SCHEDULED" || row.status === "IN_PROGRESS") ? (
                    <Button
                      disabled={updateStatus.isPending}
                      onClick={() => updateStatus.mutate({ id: row.id, status: "CANCELLED" })}
                      size="sm"
                      variant="destructive"
                    >
                      Batalkan
                    </Button>
                  ) : null}
                </div>
              )}
              searchable={false}
            />
          </CardContent>
        </Card>
      </PageContainer>
    </Dialog>
  );
}

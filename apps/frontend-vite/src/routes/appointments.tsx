/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/appointments/page.tsx
 * @description Jadwal konsultasi pasien — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5/D6.
 *
 * Hanya lapis presentasi: query/mutasi, query key, dan payload tetap sama persis.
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
import { StatusBadge, statusLabel } from "@/components/shared/feedback";
import { toast } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createAppointment,
  getApiErrorMessage,
  listAppointments,
  listDoctors,
  listPatients,
  setAppointmentStatus
} from "@/lib/simrs-api";
import type { Appointment, AppointmentStatus } from "@/lib/types";

const appointmentSchema = z.object({
  patientId: z.string().min(1, "Pasien wajib dipilih"),
  doctorId: z.string().min(1, "Dokter wajib dipilih"),
  scheduledAt: z.string().min(1, "Tanggal wajib diisi"),
  notes: z.string().optional()
});

type AppointmentFormValues = z.infer<typeof appointmentSchema>;

const statuses: AppointmentStatus[] = ["SCHEDULED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export default function AppointmentsPage() {
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const appointments = useQuery({
    queryKey: ["appointments", q],
    queryFn: () => listAppointments({ page: 1, limit: 50, q: q || undefined })
  });
  // [bug 2026-12-16] Opsi dropdown wajib limit <= 100 (PaginationQueryDto @Max(100)).
  // limit 200 ditolak ValidationPipe (400) → query error → SelectItem kosong.
  const patients = useQuery({
    queryKey: ["appointments", "patients-options"],
    queryFn: () => listPatients({ page: 1, limit: 100 })
  });
  const doctors = useQuery({
    queryKey: ["appointments", "doctors-options"],
    queryFn: () => listDoctors({ page: 1, limit: 100 })
  });

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentSchema),
    defaultValues: { patientId: "", doctorId: "", scheduledAt: "", notes: "" }
  });

  const create = useMutation({
    mutationFn: createAppointment,
    onSuccess: async () => {
      toast.success("Jadwal berhasil dibuat");
      form.reset();
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AppointmentStatus }) => setAppointmentStatus(id, status),
    onSuccess: async () => {
      toast.success("Status jadwal berhasil diperbarui");
      await qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const columns = useMemo<DataTableColumn<Appointment>[]>(
    () => [
      {
        id: "scheduledAt",
        header: "Jadwal",
        sortable: true,
        value: (row) => row.scheduledAt,
        cell: (row) => new Date(row.scheduledAt).toLocaleString("id-ID")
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
    <Dialog
      onOpenChange={(open) => {
        if (!open) form.reset();
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={
            <DialogTrigger asChild>
              <Button>Tambah Janji Temu</Button>
            </DialogTrigger>
          }
          description="Kelola jadwal konsultasi pasien dengan dokter."
          title="Jadwal Berobat"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Janji Temu</DialogTitle>
            <DialogDescription>Buat jadwal konsultasi pasien dengan dokter.</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              className="grid gap-4 md:grid-cols-2"
              onSubmit={form.handleSubmit((values) => create.mutate(values))}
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
                <FormField control={form.control} name="scheduledAt" label="Waktu jadwal" required>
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
                  <Button disabled={create.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={create.isPending} type="submit">
                  {create.isPending ? "Menyimpan…" : "Simpan jadwal"}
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
                {statuses.map((status) => (
                  <Button
                    key={status}
                    disabled={updateStatus.isPending}
                    onClick={() => updateStatus.mutate({ id: row.id, status })}
                    size="sm"
                    variant={status === row.status ? "default" : "outline"}
                  >
                    {statusLabel(status)}
                  </Button>
                ))}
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

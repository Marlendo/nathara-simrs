/**
 * @file queues.tsx
 * @path apps/frontend-vite/src/routes/queues.tsx
 * @description Antrian pasien — Nathara SIMRS.
 *   UAT 28 Des 2026: alur pasien → tujuan (departemen) → dokter + chip jadwal
 *   → tanggal daftar (hari Jakarta); gating permission; toast nomor antrian.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, statusLabel, toast } from "@/components/shared/feedback";
import { FormField, FormSection } from "@/components/shared/form";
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
import { Link, useRouter, useSearchParams } from "@/lib/navigation";
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import {
  createQueueEntry,
  getApiErrorMessage,
  listAppointments,
  listDoctors,
  listPatients,
  queueDashboard,
  setQueueStatus
} from "@/lib/simrs-api";
import type { QueueEntry, QueueStatus } from "@/lib/types";
import { formatJakartaDate, jakartaDateToday, jakartaTimeLabel } from "@/lib/waktu-jakarta";

const queueSchema = z.object({
  patientId: z.string().min(1, "Pasien wajib dipilih"),
  departmentId: z.string().optional(),
  doctorId: z.string().optional(),
  date: z.string().min(1, "Tanggal daftar wajib dipilih")
});

type QueueFormValues = z.infer<typeof queueSchema>;

const queueStatuses: QueueStatus[] = ["WAITING", "CALLED", "IN_PROGRESS", "DONE", "SKIP", "CANCEL"];
const NONE_DOCTOR_VALUE = "__none__";
const NONE_DEPARTMENT_VALUE = "__none__";

export default function QueuesPage() {
  const [date, setDate] = useState(jakartaDateToday());
  const [createOpen, setCreateOpen] = useState(false);
  const [patientQuery, setPatientQuery] = useState("");
  const [debouncedPatientQuery, setDebouncedPatientQuery] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWriteQueue = hasPermission(profile.data ?? { permissions: [], roles: [] }, "queues.write");
  const canWritePatient = hasPermission(profile.data ?? { permissions: [], roles: [] }, "patients.write");
  const canReadDepartments = hasPermission(profile.data ?? { permissions: [], roles: [] }, "departments.read");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedPatientQuery(patientQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [patientQuery]);

  const dashboard = useQuery({
    queryKey: ["queues-dashboard", date],
    queryFn: () => queueDashboard(date)
  });

  const patients = useQuery({
    queryKey: ["queues", "patients-options", debouncedPatientQuery],
    queryFn: () => listPatients({ page: 1, limit: 100, q: debouncedPatientQuery || undefined })
  });

  // Graceful: tanpa departments.read / error query, tujuan disembunyikan dan BE menurunkan dari dokter.
  const departments = useQuery({
    queryKey: ["queues", "departments-options"],
    queryFn: listDepartments,
    enabled: canReadDepartments,
    retry: false
  });
  const showDepartmentField = canReadDepartments && !departments.isError;

  const form = useForm<QueueFormValues>({
    resolver: zodResolver(queueSchema),
    defaultValues: { patientId: "", departmentId: "", doctorId: "", date: jakartaDateToday() }
  });

  const selectedDepartmentId = form.watch("departmentId") || "";
  const selectedDoctorId = form.watch("doctorId") || "";
  const selectedDate = form.watch("date") || jakartaDateToday();

  const doctors = useQuery({
    queryKey: ["queues", "doctors-options", selectedDepartmentId],
    queryFn: () => listDoctors({ page: 1, limit: 100, departmentId: selectedDepartmentId || undefined })
  });

  // D5: jadwal = janji temu dokter terpilih pada tanggal daftar (WIB).
  const doctorAppointments = useQuery({
    queryKey: ["queues", "doctor-slots", selectedDoctorId, selectedDate],
    queryFn: () => listAppointments({ page: 1, limit: 100, doctorId: selectedDoctorId, date: selectedDate }),
    enabled: Boolean(selectedDoctorId) && Boolean(selectedDate)
  });

  // Jalan cepat dari form tambah pasien (`/patients/new?returnTo=queues`).
  useEffect(() => {
    const preselected = searchParams.get("patientId");
    if (preselected && canWriteQueue) {
      form.setValue("patientId", preselected);
      setCreateOpen(true);
    }
  }, []);

  const create = useMutation({
    mutationFn: createQueueEntry,
    onSuccess: async (entry) => {
      toast.success(`Antrian berhasil ditambahkan — No. ${entry.number}`);
      form.reset({ patientId: "", departmentId: "", doctorId: "", date: jakartaDateToday() });
      setPatientQuery("");
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ["queues-dashboard"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: QueueStatus }) => setQueueStatus(id, status),
    onSuccess: async () => {
      toast.success("Status antrian berhasil diperbarui");
      await qc.invalidateQueries({ queryKey: ["queues-dashboard"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const queueSummary = useMemo(() => {
    const list = dashboard.data ?? [];
    return {
      total: list.length,
      waiting: list.filter((entry) => entry.status === "WAITING").length,
      inService: list.filter((entry) => entry.status === "IN_PROGRESS").length,
      done: list.filter((entry) => entry.status === "DONE").length
    };
  }, [dashboard.data]);

  const columns = useMemo<DataTableColumn<QueueEntry>[]>(
    () => [
      {
        id: "number",
        header: "No. antrian",
        sortable: true,
        value: (row) => row.number,
        cell: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-semibold">#{row.number}</span>
            {row.appointmentId ? (
              <StatusBadge status="INFO" label="Dari janji temu" />
            ) : null}
          </div>
        )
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
        id: "department",
        header: "Tujuan",
        value: (row) => row.department?.name ?? "",
        cell: (row) => row.department?.name ?? "-"
      },
      {
        id: "doctor",
        header: "Dokter",
        value: (row) => row.doctor?.name ?? "",
        cell: (row) => row.doctor?.name ?? "Semua dokter"
      },
      {
        id: "date",
        header: "Tanggal",
        sortable: true,
        value: (row) => row.date,
        cell: (row) => formatJakartaDate(row.date)
      },
      {
        id: "appointmentTime",
        header: "Jam janji (WIB)",
        value: (row) => (row.appointment?.scheduledAt ? jakartaTimeLabel(row.appointment.scheduledAt) : ""),
        cell: (row) => (row.appointment?.scheduledAt ? jakartaTimeLabel(row.appointment.scheduledAt) : "—")
      },
      {
        id: "status",
        header: "Status",
        sortable: true,
        value: (row) => row.status,
        cell: (row) => (
          <StatusBadge status={row.status} label={row.status === "IN_PROGRESS" ? "Dilayani" : undefined} />
        )
      }
    ],
    []
  );

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          form.reset({ patientId: "", departmentId: "", doctorId: "", date: jakartaDateToday() });
          setPatientQuery("");
        }
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={
            canWriteQueue ? <Button onClick={() => setCreateOpen(true)}>Tambah Antrean</Button> : null
          }
          description="Pantau dan kelola antrian pasien harian (WIB)."
          title="Antrian Pasien"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Antrean</DialogTitle>
            <DialogDescription>
              Pilih pasien, tujuan layanan, dokter beserta jadwalnya, lalu tanggal daftar.
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              className="space-y-5"
              onSubmit={form.handleSubmit((values) =>
                create.mutate({
                  patientId: values.patientId,
                  ...(values.departmentId ? { departmentId: values.departmentId } : {}),
                  ...(values.doctorId ? { doctorId: values.doctorId } : {}),
                  date: values.date
                })
              )}
            >
              <FormSection title="Data antrian" columns={2}>
                <div className="space-y-2">
                  <FormField control={form.control} name="patientId" label="Pasien" required>
                    {(field) => (
                      <Select value={field.value || undefined} onValueChange={field.onChange}>
                        <SelectTrigger id="queue-patient">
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
                  <Input
                    aria-label="Cari pasien"
                    onChange={(event) => setPatientQuery(event.target.value)}
                    placeholder="Cari nama atau No. RM…"
                    value={patientQuery}
                  />
                  {patients.isError ? (
                    <p className="text-xs text-destructive">Gagal memuat pasien: {getApiErrorMessage(patients.error)}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <Link
                      className="text-primary underline-offset-2 hover:underline"
                      href="/patients"
                      onClick={() => setCreateOpen(false)}
                    >
                      Lihat daftar pasien
                    </Link>
                    {canWritePatient ? (
                      <Button
                        className="h-auto p-0 text-xs text-primary underline-offset-2 hover:underline"
                        onClick={() => {
                          setCreateOpen(false);
                          router.replace("/patients/new", { returnTo: "queues" });
                        }}
                        variant="link"
                      >
                        + Tambah pasien baru
                      </Button>
                    ) : null}
                  </div>
                </div>

                {showDepartmentField ? (
                  <FormField control={form.control} name="departmentId" label="Tujuan / Departemen">
                    {(field) => (
                      <Select
                        value={field.value || NONE_DEPARTMENT_VALUE}
                        onValueChange={(value) => {
                          field.onChange(value === NONE_DEPARTMENT_VALUE ? "" : value);
                          form.setValue("doctorId", "");
                        }}
                      >
                        <SelectTrigger id="queue-department">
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

                {!doctors.isLoading && !doctors.isError && (doctors.data?.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground md:col-span-2">
                    {selectedDepartmentId
                      ? "Tidak ada dokter untuk departemen ini"
                      : "Tidak ada dokter tersedia"}
                  </p>
                ) : null}
                <FormField control={form.control} name="doctorId" label="Dokter">
                  {(field) => (
                    <Select
                      value={field.value || NONE_DOCTOR_VALUE}
                      onValueChange={(value) => field.onChange(value === NONE_DOCTOR_VALUE ? "" : value)}
                    >
                      <SelectTrigger id="queue-doctor">
                        <SelectValue placeholder="Semua dokter" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_DOCTOR_VALUE}>Semua dokter</SelectItem>
                        {(doctors.data?.data ?? []).map((doctor) => (
                          <SelectItem key={doctor.id} value={doctor.id}>
                            {doctor.code} — {doctor.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>

                <div className="space-y-1.5">
                  <Label>Jadwal dokter (WIB)</Label>
                  {!selectedDoctorId ? (
                    <p className="text-xs text-muted-foreground">Pilih dokter untuk melihat jadwal.</p>
                  ) : doctorAppointments.isError ? (
                    <p className="text-xs text-destructive">Gagal memuat jadwal: {getApiErrorMessage(doctorAppointments.error)}</p>
                  ) : (doctorAppointments.data?.data ?? []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">Tidak ada janji pada tanggal ini.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(doctorAppointments.data?.data ?? []).map((appt) => (
                        <span
                          key={appt.id}
                          className="rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium"
                        >
                          {jakartaTimeLabel(appt.scheduledAt)} WIB
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <FormField control={form.control} name="date" label="Tanggal daftar" required>
                  {(field) => <Input id="queue-date" type="date" {...field} />}
                </FormField>
              </FormSection>

              <DialogFooter>
                <DialogClose asChild>
                  <Button disabled={create.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={create.isPending} type="submit">
                  {create.isPending ? "Menyimpan…" : "Tambah antrian"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>

        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="dashboard-date">Tanggal antrian</Label>
                <Input
                  id="dashboard-date"
                  onChange={(event) => setDate(event.target.value)}
                  type="date"
                  value={date}
                />
              </div>
              <Button
                disabled={dashboard.isFetching}
                onClick={() => dashboard.refetch()}
                variant="secondary"
              >
                Muat ulang
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <SummaryCard label="Total antrian" value={queueSummary.total} />
              <SummaryCard label="Menunggu" value={queueSummary.waiting} />
              <SummaryCard label="Dilayani" value={queueSummary.inService} />
              <SummaryCard label="Selesai" value={queueSummary.done} />
            </div>

            <DataTable
              columns={columns}
              data={dashboard.data ?? []}
              emptyMessage="Belum ada antrian pada tanggal tersebut."
              error={dashboard.isError ? getApiErrorMessage(dashboard.error) : null}
              getRowId={(row) => row.id}
              loading={dashboard.isLoading}
              onRetry={() => { void dashboard.refetch(); }}
              rowActions={(row) =>
                row.appointmentId ? (
                  <span className="text-xs text-muted-foreground">Diubah lewat Janji Temu</span>
                ) : canWriteQueue ? (
                  <div className="flex flex-wrap justify-end gap-1">
                    {queueStatuses.map((status) => (
                      <Button
                        key={status}
                        disabled={updateStatus.isPending}
                        onClick={() => updateStatus.mutate({ id: row.id, status })}
                        size="sm"
                        variant={status === row.status ? "default" : "outline"}
                      >
                        {status === "IN_PROGRESS" ? "Dilayani" : statusLabel(status)}
                      </Button>
                    ))}
                  </div>
                ) : null
              }
              searchable={false}
            />
          </CardContent>
        </Card>
      </PageContainer>
    </Dialog>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-card bg-card p-4 shadow-card">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold text-foreground">{value}</div>
    </div>
  );
}

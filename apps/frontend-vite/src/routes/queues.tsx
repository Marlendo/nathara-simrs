/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/queues/page.tsx
 * @description Antrian pasien — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5/D6.
 *
 * Status antrian, query key, dan mutasi tetap sama persis.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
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
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createQueueEntry,
  getApiErrorMessage,
  listDoctors,
  listPatients,
  queueDashboard,
  setQueueStatus
} from "@/lib/simrs-api";
import type { QueueEntry, QueueStatus } from "@/lib/types";

const queueSchema = z.object({
  patientId: z.string().min(1, "Pasien wajib dipilih"),
  doctorId: z.string().optional(),
  date: z.string().min(1, "Tanggal wajib dipilih")
});

type QueueFormValues = z.infer<typeof queueSchema>;

const queueStatuses: QueueStatus[] = ["WAITING", "CALLED", "IN_SERVICE", "DONE", "CANCELLED"];
const NONE_DOCTOR_VALUE = "__none__";

function todayValue() {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

export default function QueuesPage() {
  const [date, setDate] = useState(todayValue());
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const dashboard = useQuery({
    queryKey: ["queues-dashboard", date],
    queryFn: () => queueDashboard(date)
  });

  // [bug 2026-12-16] limit <= 100 (PaginationQueryDto @Max(100)); 200 → 400 → opsi kosong.
  const patients = useQuery({
    queryKey: ["queues", "patients-options"],
    queryFn: () => listPatients({ page: 1, limit: 100 })
  });

  const doctors = useQuery({
    queryKey: ["queues", "doctors-options"],
    queryFn: () => listDoctors({ page: 1, limit: 100 })
  });

  const form = useForm<QueueFormValues>({
    resolver: zodResolver(queueSchema),
    defaultValues: {
      patientId: "",
      doctorId: "",
      date: `${todayValue()}T08:00`
    }
  });

  const create = useMutation({
    mutationFn: createQueueEntry,
    onSuccess: async () => {
      toast.success("Antrian berhasil ditambahkan");
      form.reset();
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
      inService: list.filter((entry) => entry.status === "IN_SERVICE").length,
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
        cell: (row) => <span className="font-mono font-semibold">#{row.number}</span>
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
        cell: (row) => row.doctor?.name ?? "Semua dokter"
      },
      {
        id: "date",
        header: "Waktu",
        sortable: true,
        value: (row) => row.date,
        cell: (row) => new Date(row.date).toLocaleString("id-ID")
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
              <Button>Tambah Antrean</Button>
            </DialogTrigger>
          }
          description="Pantau dan kelola antrian pasien harian."
          title="Antrian Pasien"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Antrean</DialogTitle>
            <DialogDescription>Tambahkan pasien ke antrian harian.</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((values) => create.mutate(values))}>
              <FormSection title="Data antrian" columns={3}>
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
                          <SelectItem key={doctor.id} value={doctor.id}>{doctor.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={form.control} name="date" label="Waktu antrian" required>
                  {(field) => <Input id="queue-date" type="datetime-local" {...field} />}
                </FormField>
              </FormSection>
              <DialogFooter className="mt-6">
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
            rowActions={(row) => (
              <div className="flex flex-wrap justify-end gap-1">
                {queueStatuses.map((status) => (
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

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-card bg-card p-4 shadow-card">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold text-foreground">{value}</div>
    </div>
  );
}

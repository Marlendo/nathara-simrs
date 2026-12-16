/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/radiology/page.tsx
 * @description Radiologi — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5/D6.
 *
 * Schema, status order, query key, dan payload API TIDAK diubah.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, LoadingState, StatusBadge, statusLabel, toast } from "@/components/shared/feedback";
import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  addRadiologyResult,
  createRadiologyOrder,
  getApiErrorMessage,
  listDoctors,
  listRadiologyOrders,
  listVisits,
  radiologyDailySummary,
  setRadiologyOrderStatus
} from "@/lib/simrs-api";
import type { RadiologyOrder } from "@/lib/types";

type RadiologyOrderStatus = "MENUNGGU" | "PROSES" | "SELESAI" | "BATAL";

const orderStatuses: RadiologyOrderStatus[] = ["MENUNGGU", "PROSES", "SELESAI", "BATAL"];

const createOrderSchema = z.object({
  visitId: z.string().min(1, "Kunjungan wajib dipilih"),
  doctorId: z.string().min(1, "Dokter wajib dipilih"),
  examType: z.string().min(2, "Jenis pemeriksaan wajib diisi"),
  notes: z.string().optional()
});

const addResultSchema = z.object({
  orderId: z.string().min(1, "Order wajib dipilih"),
  description: z.string().min(2, "Deskripsi wajib diisi"),
  impression: z.string().optional(),
  filePath: z.string().optional()
});

type CreateOrderValues = z.infer<typeof createOrderSchema>;
type AddResultValues = z.infer<typeof addResultSchema>;

function todayValue() {
  return new Date().toISOString().slice(0, 10);
}

export default function RadiologyPage() {
  const [q, setQ] = useState("");
  const [date, setDate] = useState(todayValue());
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const orders = useQuery({
    queryKey: ["radiology", "orders", q],
    queryFn: () => listRadiologyOrders({ page: 1, limit: 100, q: q || undefined })
  });

  const summary = useQuery({
    queryKey: ["radiology", "summary", date],
    queryFn: () => radiologyDailySummary(date)
  });

  const visits = useQuery({
    queryKey: ["radiology", "visit-options"],
    // [bug 2026-12-16] limit <= 100 (PaginationQueryDto @Max(100)); 200 → 400 → opsi kosong.
    queryFn: () => listVisits({ page: 1, limit: 100 })
  });

  const doctors = useQuery({
    queryKey: ["radiology", "doctor-options"],
    queryFn: () => listDoctors({ page: 1, limit: 100 })
  });

  const createOrderForm = useForm<CreateOrderValues>({
    resolver: zodResolver(createOrderSchema),
    defaultValues: { visitId: "", doctorId: "", examType: "", notes: "" }
  });

  const addResultForm = useForm<AddResultValues>({
    resolver: zodResolver(addResultSchema),
    defaultValues: { orderId: "", description: "", impression: "", filePath: "" }
  });

  const createOrder = useMutation({
    mutationFn: createRadiologyOrder,
    onSuccess: async () => {
      toast.success("Order radiologi berhasil dibuat");
      createOrderForm.reset({ visitId: "", doctorId: "", examType: "", notes: "" });
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ["radiology"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RadiologyOrderStatus }) =>
      setRadiologyOrderStatus(id, status),
    onSuccess: async () => {
      toast.success("Status order radiologi berhasil diperbarui");
      await qc.invalidateQueries({ queryKey: ["radiology"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const addResult = useMutation({
    mutationFn: (values: AddResultValues) =>
      addRadiologyResult(values.orderId, {
        description: values.description,
        impression: values.impression,
        filePath: values.filePath
      }),
    onSuccess: async () => {
      toast.success("Hasil radiologi berhasil ditambahkan");
      addResultForm.reset({ orderId: "", description: "", impression: "", filePath: "" });
      await qc.invalidateQueries({ queryKey: ["radiology"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const columns = useMemo<DataTableColumn<RadiologyOrder>[]>(
    () => [
      {
        id: "examType",
        header: "Pemeriksaan",
        sortable: true,
        cell: (row) => (
          <div>
            <span className="font-medium">{row.examType}</span>
            <span className="block text-xs text-muted-foreground">
              {row.visit?.patient?.name ?? "Pasien tidak diketahui"} · {row.doctor?.name ?? "Dokter tidak diketahui"}
            </span>
          </div>
        )
      },
      {
        id: "orderedAt",
        header: "Waktu order",
        sortable: true,
        value: (row) => row.orderedAt,
        cell: (row) => new Date(row.orderedAt).toLocaleString("id-ID")
      },
      {
        id: "results",
        header: "Hasil",
        align: "right",
        value: (row) => row.results?.length ?? 0,
        cell: (row) => row.results?.length ?? 0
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
        if (!open) createOrderForm.reset({ visitId: "", doctorId: "", examType: "", notes: "" });
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={
            <DialogTrigger asChild>
              <Button>Tambah Order Radiologi</Button>
            </DialogTrigger>
          }
          description="Kelola order dan hasil pemeriksaan radiologi."
          title="Radiologi"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Order Radiologi</DialogTitle>
            <DialogDescription>Buat order pemeriksaan radiologi baru.</DialogDescription>
          </DialogHeader>
          <Form {...createOrderForm}>
            <form onSubmit={createOrderForm.handleSubmit((values) => createOrder.mutate(values))}>
              <FormSection title="Data order" columns={2}>
                <FormField control={createOrderForm.control} name="visitId" label="Kunjungan" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="rad-visit">
                        <SelectValue placeholder="Pilih kunjungan" />
                      </SelectTrigger>
                      <SelectContent>
                        {(visits.data?.data ?? []).map((visit) => (
                          <SelectItem key={visit.id} value={visit.id}>
                            {visit.id.slice(0, 8)} — {visit.patient?.name ?? "Pasien tidak diketahui"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={createOrderForm.control} name="doctorId" label="Dokter" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="rad-doctor">
                        <SelectValue placeholder="Pilih dokter" />
                      </SelectTrigger>
                      <SelectContent>
                        {(doctors.data?.data ?? []).map((doctor) => (
                          <SelectItem key={doctor.id} value={doctor.id}>{doctor.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={createOrderForm.control} name="examType" label="Jenis pemeriksaan" required>
                  {(field) => <Input id="rad-exam-type" placeholder="Foto thorax PA" {...field} />}
                </FormField>
                <FormField control={createOrderForm.control} name="notes" label="Catatan">
                  {(field) => (
                    <Input id="rad-notes" placeholder="Catatan klinis" {...field} value={field.value ?? ""} />
                  )}
                </FormField>
              </FormSection>
              <DialogFooter className="mt-6">
                <DialogClose asChild>
                  <Button disabled={createOrder.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={createOrder.isPending} type="submit">
                  {createOrder.isPending ? "Menyimpan…" : "Buat order"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ringkasan harian</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="rad-summary-date">Tanggal</Label>
              <Input
                id="rad-summary-date"
                onChange={(event) => setDate(event.target.value)}
                type="date"
                value={date}
              />
            </div>
            <Button disabled={summary.isFetching} onClick={() => summary.refetch()} variant="secondary">
              Muat ulang ringkasan
            </Button>
          </div>

          {summary.isLoading ? <LoadingState label="Memuat ringkasan radiologi…" /> : null}
          {summary.isError ? (
            <ErrorState message={getApiErrorMessage(summary.error)} onRetry={() => { void summary.refetch(); }} />
          ) : null}
          {summary.data ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <SummaryCard label="Menunggu" value={summary.data.counts.menunggu} />
              <SummaryCard label="Dalam proses" value={summary.data.counts.proses} />
              <SummaryCard label="Selesai" value={summary.data.counts.selesai} />
              <SummaryCard label="Total" value={summary.data.counts.total} />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Input hasil radiologi</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...addResultForm}>
            <form onSubmit={addResultForm.handleSubmit((values) => addResult.mutate(values))}>
              <FormSection title="Hasil pemeriksaan" columns={2}>
                <div className="md:col-span-2">
                  <FormField control={addResultForm.control} name="orderId" label="Order" required>
                    {(field) => (
                      <Select value={field.value || undefined} onValueChange={field.onChange}>
                        <SelectTrigger id="rad-order">
                          <SelectValue placeholder="Pilih order" />
                        </SelectTrigger>
                        <SelectContent>
                          {(orders.data?.data ?? []).map((order) => (
                            <SelectItem key={order.id} value={order.id}>
                              {order.examType} — {order.visit?.patient?.name ?? "Pasien tidak diketahui"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                </div>
                <div className="md:col-span-2">
                  <FormField control={addResultForm.control} name="description" label="Deskripsi" required>
                    {(field) => (
                      <Input id="rad-description" placeholder="Tampak infiltrat di paru kanan bawah" {...field} />
                    )}
                  </FormField>
                </div>
                <FormField control={addResultForm.control} name="impression" label="Kesan">
                  {(field) => (
                    <Input id="rad-impression" placeholder="Pneumonia lobus kanan bawah" {...field} value={field.value ?? ""} />
                  )}
                </FormField>
                <FormField control={addResultForm.control} name="filePath" label="Lokasi berkas">
                  {(field) => (
                    <Input id="rad-file-path" placeholder="/storage/radiologi/hasil.jpg" {...field} value={field.value ?? ""} />
                  )}
                </FormField>
              </FormSection>
              <div className="mt-6">
                <FormActions>
                  <Button disabled={addResult.isPending} type="submit">
                    {addResult.isPending ? "Menyimpan…" : "Tambah hasil"}
                  </Button>
                </FormActions>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar order radiologi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="rad-order-search">Cari order</Label>
              <Input
                id="rad-order-search"
                onChange={(event) => setQ(event.target.value)}
                placeholder="Cari pasien, dokter, status, atau jenis pemeriksaan…"
                value={q}
              />
            </div>
            <Button disabled={orders.isFetching} onClick={() => orders.refetch()} variant="secondary">
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={orders.data?.data ?? []}
            emptyMessage="Belum ada order radiologi."
            error={orders.isError ? getApiErrorMessage(orders.error) : null}
            getRowId={(row) => row.id}
            loading={orders.isLoading}
            onRetry={() => { void orders.refetch(); }}
            rowActions={(row) => (
              <div className="flex flex-wrap justify-end gap-1">
                {orderStatuses.map((status) => (
                  <Button
                    key={status}
                    disabled={setStatus.isPending}
                    onClick={() => setStatus.mutate({ id: row.id, status })}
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

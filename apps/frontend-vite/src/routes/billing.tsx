/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/billing/page.tsx
 * @description Kasir / billing — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5/D6.
 *
 * Jalur tagihan, status penjaminan, dan payload mutasi TIDAK diubah.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, toast } from "@/components/shared/feedback";
import { FormField, FormSection } from "@/components/shared/form";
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
import { getLegacyBillingStatus } from "@/lib/f6-api";
import { guarantorLabel } from "@/lib/guarantors-api";
import {
  isRateLimitError,
  queryRetryDelay,
  RATE_LIMIT_HINT,
  RATE_LIMIT_MESSAGE,
  shouldRetryQuery
} from "@/lib/query-retry";
import { createInvoice, getApiErrorMessage, listBilling, listVisits, markInvoicePaid } from "@/lib/simrs-api";
import type { BillingInvoice } from "@/lib/types";

const invoiceSchema = z.object({
  visitId: z.string().min(1, "Kunjungan wajib dipilih"),
  itemName: z.string().optional(),
  qty: z.coerce.number().int().min(1).optional(),
  price: z.coerce.number().int().min(0).optional()
});

type InvoiceFormValues = z.infer<typeof invoiceSchema>;

export default function BillingPage() {
  // `searchInput` = nilai ketikan; `q` = nilai yang benar-benar dipakai query.
  // Pemisahan ini menghentikan auto-fetch tiap karakter (penyebab 429).
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const invoices = useQuery({
    queryKey: ["billing", q],
    queryFn: () => listBilling({ page: 1, limit: 100, q: q || undefined }),
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay,
    staleTime: 30_000
  });

  const visits = useQuery({
    queryKey: ["billing", "visit-options"],
    // [bug 2026-12-16] limit <= 100 (PaginationQueryDto @Max(100)); 200 → 400 → opsi kosong.
    queryFn: () => listVisits({ page: 1, limit: 100 }),
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay
  });

  // [F6 / AC-1] Status arsip jalur warisan (bukan data rahasia, tanpa secret).
  const legacy = useQuery({
    queryKey: ["f6-legacy-billing"],
    queryFn: getLegacyBillingStatus,
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay
  });

  /** Cari hanya dikirim lewat tombol/Enter — bukan saat pengguna mengetik. */
  const submitSearch = () => {
    const next = searchInput.trim();
    if (next === q) {
      void invoices.refetch();
      return;
    }
    setQ(next);
  };

  const rateLimited = invoices.isError && isRateLimitError(invoices.error);

  const form = useForm<InvoiceFormValues>({
    resolver: zodResolver(invoiceSchema),
    defaultValues: { visitId: "", itemName: "", qty: 1, price: 0 }
  });

  const create = useMutation({
    mutationFn: (values: InvoiceFormValues) => {
      const withItem = values.itemName?.trim()
        ? { items: [{ name: values.itemName.trim(), qty: values.qty ?? 1, price: values.price ?? 0 }] }
        : {};
      return createInvoice({ visitId: values.visitId, ...withItem });
    },
    onSuccess: async () => {
      toast.success("Tagihan berhasil dibuat");
      form.reset({ visitId: "", itemName: "", qty: 1, price: 0 });
      setCreateOpen(false);
      await qc.invalidateQueries({ queryKey: ["billing"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const setPaid = useMutation({
    mutationFn: markInvoicePaid,
    onSuccess: async () => {
      toast.success("Tagihan ditandai lunas");
      await qc.invalidateQueries({ queryKey: ["billing"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const legacyStatus = legacy.isLoading
    ? "memeriksa status…"
    : legacy.isError
      ? "status tidak dapat dicek"
      : legacy.data?.writeBlocked
        ? "penulisan ditolak (data tetap utuh)"
        : "status penulisan tidak valid";

  const columns = useMemo<DataTableColumn<BillingInvoice>[]>(
    () => [
      {
        id: "number",
        header: "No. tagihan",
        sortable: true,
        cell: (row) => <span className="font-mono text-xs font-medium">{row.number}</span>
      },
      {
        id: "patient",
        header: "Pasien",
        value: (row) => row.visit?.patient?.name ?? "",
        cell: (row) => (
          <div>
            <span className="font-medium">{row.visit?.patient?.name ?? "-"}</span>
            <span className="block text-xs text-muted-foreground">
              Kunjungan: {row.visit?.id ?? row.visitId}
            </span>
          </div>
        )
      },
      {
        id: "guarantor",
        header: "Penjamin",
        value: (row) => guarantorLabel(row.guarantor),
        cell: (row) => guarantorLabel(row.guarantor)
      },
      {
        id: "status",
        header: "Status",
        sortable: true,
        value: (row) => row.status,
        cell: (row) => <StatusBadge status={row.status} />
      },
      {
        id: "total",
        header: "Total",
        sortable: true,
        align: "right",
        value: (row) => row.total,
        cell: (row) => <span className="font-semibold">Rp {row.total.toLocaleString("id-ID")}</span>
      },
      {
        id: "items",
        header: "Item",
        align: "right",
        value: (row) => row.items.length,
        cell: (row) => row.items.length
      }
    ],
    []
  );

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) form.reset({ visitId: "", itemName: "", qty: 1, price: 0 });
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={
            <DialogTrigger asChild>
              <Button>Tambah Tagihan</Button>
            </DialogTrigger>
          }
          description="Satu jalur invoice: BillingInvoice. Penjamin dan status lunas dipakai saat penutupan kunjungan."
          title="Kasir — Billing"
        />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Jalur tagihan tunggal (Fase 6)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            Aktif: <strong>BillingInvoice</strong> — satu-satunya jalur pembuatan tagihan.
          </p>
          <p>
            Diarsipkan: Billing · BillingItemV2 · Payment — {legacyStatus}
          </p>
          <p className="text-xs text-muted-foreground">
            RME harus ada sebelum tagihan dibuat; tagihan lunas/tertanggung penjamin sebelum RME difinalkan.
          </p>
        </CardContent>
      </Card>

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Tagihan</DialogTitle>
            <DialogDescription>Buat invoice baru untuk kunjungan pasien.</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((values) => create.mutate(values))}>
              <FormSection title="Data tagihan" columns={2}>
                <FormField control={form.control} name="visitId" label="Kunjungan" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="visitId">
                        <SelectValue placeholder="Pilih kunjungan" />
                      </SelectTrigger>
                      <SelectContent>
                        {(visits.data?.data ?? []).map((visit) => (
                          <SelectItem key={visit.id} value={visit.id}>
                            {visit.id} — {visit.patient?.name ?? "Pasien tidak diketahui"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={form.control} name="itemName" label="Item awal (opsional)">
                  {(field) => (
                    <Input id="itemName" {...field} value={field.value ?? ""} placeholder="Konsultasi" />
                  )}
                </FormField>
                <FormField control={form.control} name="qty" label="Jumlah">
                  {(field) => <Input id="qty" type="number" {...field} />}
                </FormField>
                <FormField control={form.control} name="price" label="Harga satuan">
                  {(field) => <Input id="price" type="number" {...field} />}
                </FormField>
              </FormSection>
              <DialogFooter className="mt-6">
                <DialogClose asChild>
                  <Button disabled={create.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={create.isPending} type="submit">
                  {create.isPending ? "Menyimpan…" : "Buat tagihan"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="billing-search">Cari tagihan</Label>
              <Input
                id="billing-search"
                onChange={(event) => setSearchInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submitSearch();
                }}
                placeholder="Cari nomor tagihan atau pasien…"
                value={searchInput}
              />
            </div>
            <Button onClick={submitSearch} variant="secondary">
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={invoices.data?.data ?? []}
            emptyMessage="Belum ada tagihan."
            error={
              invoices.isError
                ? rateLimited ? RATE_LIMIT_HINT : getApiErrorMessage(invoices.error)
                : null
            }
            errorTitle={rateLimited ? RATE_LIMIT_MESSAGE : undefined}
            getRowId={(row) => row.id}
            loading={invoices.isLoading}
            onRetry={() => { void invoices.refetch(); }}
            rowActions={(row) => (
              <Button
                disabled={row.status === "PAID" || setPaid.isPending}
                onClick={() => setPaid.mutate(row.id)}
                size="sm"
                variant="outline"
              >
                Tandai lunas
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

/**
 * @file page.tsx
 * @path apps/frontend-vite/src/routes/billing.tsx
 * @description Kasir / billing — Nathara SIMRS.
 *   UAT 28 Des 2026: dropdown memakai GET /billing/visit-options (billing.read),
 *   pencarian pasien/MRN, error state jelas, gating `billing.write` (D3/F-01).
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, toast } from "@/components/shared/feedback";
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
import { guarantorLabel } from "@/lib/guarantors-api";
import { hasPermission } from "@/lib/nav/registry";
import {
  isRateLimitError,
  queryRetryDelay,
  RATE_LIMIT_HINT,
  RATE_LIMIT_MESSAGE,
  shouldRetryQuery
} from "@/lib/query-retry";
import { getMyProfile } from "@/lib/profile-api";
import {
  createInvoice,
  getApiErrorMessage,
  listBilling,
  listBillingVisitOptions,
  markInvoicePaid
} from "@/lib/simrs-api";
import type { BillingInvoice } from "@/lib/types";
import { formatJakartaDateTime } from "@/lib/waktu-jakarta";

const invoiceSchema = z.object({
  visitId: z.string().min(1, "Kunjungan wajib dipilih"),
  itemName: z.string().optional(),
  qty: z.coerce.number().int().min(1).optional(),
  price: z.coerce.number().int().min(0).optional()
});

type InvoiceFormValues = z.infer<typeof invoiceSchema>;

export default function BillingPage() {
  // `searchInput` = nilai ketikan; `q` = nilai yang benar-benar dipakai query.
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [visitSearch, setVisitSearch] = useState("");
  const [visitQuery, setVisitQuery] = useState("");
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "billing.write");

  useEffect(() => {
    const timer = setTimeout(() => setVisitQuery(visitSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [visitSearch]);

  const invoices = useQuery({
    queryKey: ["billing", q],
    queryFn: () => listBilling({ page: 1, limit: 100, q: q || undefined }),
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay,
    staleTime: 30_000
  });

  const visitOptions = useQuery({
    queryKey: ["billing", "visit-options", visitQuery],
    queryFn: () => listBillingVisitOptions({ page: 1, limit: 100, q: visitQuery || undefined }),
    retry: shouldRetryQuery,
    retryDelay: queryRetryDelay
  });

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
        if (!open) {
          form.reset({ visitId: "", itemName: "", qty: 1, price: 0 });
          setVisitSearch("");
        }
        setCreateOpen(open);
      }}
      open={createOpen}
    >
      <PageContainer>
        <PageHeader
          action={canWrite ? <Button onClick={() => setCreateOpen(true)}>Tambah Tagihan</Button> : null}
          description="Satu jalur invoice: BillingInvoice. Penjamin dan status lunas dipakai saat penutupan kunjungan."
          title="Kasir — Billing"
        />

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Tagihan</DialogTitle>
            <DialogDescription>Buat invoice untuk kunjungan terbuka yang belum ditagih.</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((values) => create.mutate(values))}>
              <FormSection title="Data tagihan" columns={2}>
                <div className="space-y-2">
                  <FormField control={form.control} name="visitId" label="Kunjungan" required>
                    {(field) => (
                      <Select value={field.value || undefined} onValueChange={field.onChange}>
                        <SelectTrigger id="visitId">
                          <SelectValue placeholder="Pilih kunjungan" />
                        </SelectTrigger>
                        <SelectContent>
                          {(visitOptions.data?.data ?? []).map((visit) => (
                            <SelectItem key={visit.id} value={visit.id}>
                              {visit.patient?.name ?? "Pasien"} — {visit.patient?.mrn ?? "-"} —{" "}
                              {formatJakartaDateTime(visit.startedAt)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormField>
                  <Input
                    aria-label="Cari kunjungan"
                    onChange={(event) => setVisitSearch(event.target.value)}
                    placeholder="Cari nama pasien atau No. RM…"
                    value={visitSearch}
                  />
                  {visitOptions.isError ? (
                    <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
                      <p>Gagal memuat opsi kunjungan: {getApiErrorMessage(visitOptions.error)}</p>
                      <Button onClick={() => visitOptions.refetch()} size="sm" type="button" variant="outline">
                        Muat ulang
                      </Button>
                    </div>
                  ) : visitOptions.isSuccess && (visitOptions.data?.data ?? []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Tidak ada kunjungan terbuka tanpa tagihan untuk kata kunci ini.
                    </p>
                  ) : null}
                </div>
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
                <Button disabled={create.isPending || visitOptions.isError} type="submit">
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
              rowActions={(row) =>
                canWrite ? (
                  <Button
                    disabled={row.status === "PAID" || setPaid.isPending}
                    onClick={() => setPaid.mutate(row.id)}
                    size="sm"
                    variant="outline"
                  >
                    Tandai lunas
                  </Button>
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

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/medicines/page.tsx
 * @description Katalog obat — modul percontohan adopsi DataTable + FormField (FASE 5).
 * @see plan/sa_simrs_0008_audit_ui.md §9 DoD: 2 modul percontohan tanpa ubah route/API/SSO.
 *
 * Perubahan hanya lapis presentasi: tabel manual → DataTable shared, FormField manual →
 * shared FormField, label/toast Bahasa Indonesia. Query/mutasi tetap memanggil API existing.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "@/components/shared/feedback";
import { z } from "zod";

import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { FormField } from "@/components/shared/form";
import { Badge } from "@/components/ui/badge";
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
import { hasPermission } from "@/lib/nav/registry";
import { getMyProfile } from "@/lib/profile-api";
import { createMedicine, deleteMedicine, getApiErrorMessage, listMedicines } from "@/lib/simrs-api";
import type { Medicine } from "@/lib/types";

const medicineSchema = z.object({
  sku: z.string().min(2, "SKU wajib diisi"),
  name: z.string().min(2, "Nama wajib diisi"),
  unit: z.string().optional(),
  stock: z.coerce.number().int().min(0, "Stok tidak boleh negatif"),
  price: z.coerce.number().int().min(0, "Harga tidak boleh negatif")
});

type MedicineFormValues = z.infer<typeof medicineSchema>;

export default function MedicinesPage() {
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const canWrite = hasPermission(profile.data ?? { permissions: [], roles: [] }, "medicines.write");

  const medicines = useQuery({
    queryKey: ["medicines", q],
    queryFn: () => listMedicines({ page: 1, limit: 100, q: q || undefined })
  });

  const form = useForm<MedicineFormValues>({
    resolver: zodResolver(medicineSchema),
    defaultValues: { sku: "", name: "", unit: "tablet", stock: 0, price: 0 }
  });

  const create = useMutation({
    mutationFn: createMedicine,
    onSuccess: () => {
      toast.success("Obat berhasil ditambahkan");
      form.reset({ sku: "", name: "", unit: "tablet", stock: 0, price: 0 });
      setCreateOpen(false);
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    // SA-SIMRS-0018: list di-refresh juga saat mutasi gagal — hindari tampilan basi.
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["medicines"] });
    }
  });

  const remove = useMutation({
    mutationFn: deleteMedicine,
    onSuccess: () => toast.success("Obat berhasil dihapus"),
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["medicines"] });
    }
  });

  const columns = useMemo<DataTableColumn<Medicine>[]>(
    () => [
      { id: "sku", header: "SKU", cell: (row) => <span className="font-mono text-xs">{row.sku}</span> },
      { id: "name", header: "Nama", cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "unit", header: "Satuan", cell: (row) => row.unit },
      {
        id: "stock",
        header: "Stok",
        value: (row) => row.stock,
        cell: (row) => (
          <Badge variant={row.stock > 0 ? "success" : "danger"}>{row.stock}</Badge>
        )
      },
      {
        id: "price",
        header: "Harga",
        value: (row) => row.price,
        cell: (row) => `Rp ${row.price.toLocaleString("id-ID")}`
      }
    ],
    []
  );

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) form.reset({ sku: "", name: "", unit: "tablet", stock: 0, price: 0 });
        setCreateOpen(open);
      }}
      open={createOpen}
    >
    <div className="space-y-6 p-6">
      <PageHeader
        action={canWrite ? <DialogTrigger asChild><Button>Tambah Obat</Button></DialogTrigger> : null}
        description="Stok dan harga obat"
        title="Obat dan Farmasi"
      />

      {!canWrite ? (
        <p className="text-sm text-muted-foreground">
          Anda hanya dapat melihat katalog — hubungi Apoteker/Admin Sistem untuk mengubah obat.
        </p>
      ) : null}

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tambah Obat</DialogTitle>
          <DialogDescription>Tambahkan obat baru ke katalog farmasi.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
            <form
              className="grid gap-4 md:grid-cols-5"
              onSubmit={form.handleSubmit((values) => create.mutate(values))}
            >
              <FormField control={form.control} label="SKU" name="sku" required>
                {(field) => <Input {...field} id="sku" placeholder="MED003" />}
              </FormField>
              <FormField control={form.control} label="Nama obat" name="name" required>
                {(field) => <Input {...field} id="name" placeholder="Nama obat" />}
              </FormField>
              <FormField control={form.control} label="Satuan" name="unit">
                {(field) => (
                  <Input {...field} value={field.value ?? ""} id="unit" placeholder="tablet" />
                )}
              </FormField>
              <FormField control={form.control} label="Stok" name="stock" required>
                {(field) => <Input {...field} id="stock" type="number" />}
              </FormField>
              <FormField control={form.control} label="Harga" name="price" required>
                {(field) => <Input {...field} id="price" type="number" />}
              </FormField>
              <DialogFooter className="md:col-span-5">
                <DialogClose asChild>
                  <Button disabled={create.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={create.isPending} type="submit">
                  {create.isPending ? "Menyimpan…" : "Simpan obat"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
      </DialogContent>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              onChange={(event) => setQ(event.target.value)}
              placeholder="Cari obat…"
              value={q}
            />
            <Button
              disabled={medicines.isFetching}
              onClick={() => medicines.refetch()}
              variant="secondary"
            >
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={medicines.data?.data ?? []}
            emptyMessage="Belum ada obat yang tercatat."
            error={medicines.isError ? getApiErrorMessage(medicines.error) : null}
            getRowId={(row) => row.id}
            loading={medicines.isLoading}
            onRetry={() => { void medicines.refetch(); }}
            rowActions={(row) =>
              canWrite ? (
                <Button
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(row.id)}
                  size="sm"
                  variant="destructive"
                >
                  Hapus
                </Button>
              ) : null
            }
            searchable={false}
          />
        </CardContent>
      </Card>
    </div>
    </Dialog>
  );
}

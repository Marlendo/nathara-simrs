/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/doctors/page.tsx
 * @description Master data dokter — modul percontohan adopsi DataTable + FormField (FASE 5).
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
import { createDoctor, deleteDoctor, getApiErrorMessage, listDoctors } from "@/lib/simrs-api";
import type { Doctor } from "@/lib/types";

const doctorSchema = z.object({
  name: z.string().min(2, "Nama wajib diisi"),
  specialty: z.string().optional(),
  phone: z
    .union([z.literal(""), z.string().regex(/^\d{1,13}$/, "Telepon hanya boleh angka, maksimal 13 digit")])
    .optional()
});

type DoctorFormValues = z.infer<typeof doctorSchema>;

export default function DoctorsPage() {
  const [q, setQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const qc = useQueryClient();

  const doctors = useQuery({
    queryKey: ["doctors", q],
    queryFn: () => listDoctors({ page: 1, limit: 50, q: q || undefined })
  });

  const form = useForm<DoctorFormValues>({
    resolver: zodResolver(doctorSchema),
    defaultValues: { name: "", specialty: "", phone: "" }
  });

  const create = useMutation({
    mutationFn: createDoctor,
    onSuccess: () => {
      toast.success("Dokter berhasil ditambahkan");
      form.reset();
      setCreateOpen(false);
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    // SA-SIMRS-0018: list di-refresh juga saat mutasi gagal — hindari tampilan basi.
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["doctors"] });
    }
  });

  const remove = useMutation({
    mutationFn: deleteDoctor,
    onSuccess: () => toast.success("Dokter berhasil dihapus"),
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["doctors"] });
    }
  });

  const columns = useMemo<DataTableColumn<Doctor>[]>(
    () => [
      { id: "code", header: "Kode", cell: (row) => <span className="font-mono text-xs">{row.code}</span> },
      { id: "name", header: "Nama", cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "specialty", header: "Spesialisasi", cell: (row) => row.specialty || "-" },
      { id: "phone", header: "Telepon", cell: (row) => row.phone || "-" }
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
    <div className="space-y-6 p-6">
      <PageHeader
        action={
          <DialogTrigger asChild>
            <Button>Tambah Dokter</Button>
          </DialogTrigger>
        }
        description="Kelola master data dokter"
        title="Dokter"
      />

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tambah Dokter</DialogTitle>
          <DialogDescription>Tambahkan dokter baru ke master data.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
            <form
              className="grid gap-4 md:grid-cols-2"
              onSubmit={form.handleSubmit((values) => create.mutate(values))}
            >
              <div className="space-y-1.5">
                <Label>Kode dokter</Label>
                <p className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  Kode dibuat otomatis saat disimpan (DR + 3 digit).
                </p>
              </div>
              <FormField
                control={form.control}
                label="Nama dokter"
                name="name"
                required
              >
                {(field) => <Input {...field} id="name" placeholder="Dr. Nama" />}
              </FormField>
              <FormField control={form.control} label="Spesialisasi" name="specialty">
                {(field) => (
                  <Input {...field} value={field.value ?? ""} id="specialty" placeholder="Spesialis" />
                )}
              </FormField>
              <FormField
                control={form.control}
                label="Telepon"
                name="phone"
                description="Opsional; hanya angka, maksimal 13 digit."
              >
                {(field) => (
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id="phone"
                    inputMode="numeric"
                    placeholder="08xxxxxxxxxx"
                  />
                )}
              </FormField>
              <DialogFooter className="md:col-span-2">
                <DialogClose asChild>
                  <Button disabled={create.isPending} type="button" variant="secondary">
                    Batal
                  </Button>
                </DialogClose>
                <Button disabled={create.isPending} type="submit">
                  {create.isPending ? "Menyimpan…" : "Simpan dokter"}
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
              placeholder="Cari dokter…"
              value={q}
            />
            <Button
              disabled={doctors.isFetching}
              onClick={() => doctors.refetch()}
              variant="secondary"
            >
              Cari
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={doctors.data?.data ?? []}
            emptyMessage="Belum ada dokter yang tercatat."
            error={doctors.isError ? getApiErrorMessage(doctors.error) : null}
            getRowId={(row) => row.id}
            loading={doctors.isLoading}
            onRetry={() => { void doctors.refetch(); }}
            rowActions={(row) => (
              <Button
                disabled={remove.isPending}
                onClick={() => remove.mutate(row.id)}
                size="sm"
                variant="destructive"
              >
                Hapus
              </Button>
            )}
            searchable={false}
          />
        </CardContent>
      </Card>
    </div>
    </Dialog>
  );
}

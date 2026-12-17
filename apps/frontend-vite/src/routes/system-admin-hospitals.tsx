/**
 * @file system-admin-hospitals.tsx
 * @path apps/frontend-vite/src/routes/system-admin-hospitals.tsx
 * @description [SA-SIMRS-0021 Batch 2 / B-T10] Manajemen Rumah Sakit —
 *   daftar + tambah/edit RS. Hanya pintu SSO (/system-admin sudah requireSsoSession).
 *   `code` immutable saat edit. TANPA seed/demo, TANPA data pasien.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, LoadingState, StatusBadge, toast } from "@/components/shared/feedback";
import { PageContainer, PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  createHospital,
  listHospitalProfiles,
  updateHospital,
  type HospitalProfile
} from "@/lib/hospital-admin-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

type FormState = {
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  status: "ACTIVE" | "INACTIVE";
};

const EMPTY_FORM: FormState = {
  code: "",
  name: "",
  address: "",
  phone: "",
  email: "",
  logoUrl: "",
  status: "ACTIVE"
};

function toForm(row: HospitalProfile): FormState {
  return {
    code: row.code,
    name: row.name,
    address: row.address,
    phone: row.phone,
    email: row.email,
    logoUrl: row.logoUrl ?? "",
    status: row.status === "INACTIVE" ? "INACTIVE" : "ACTIVE"
  };
}

export default function SystemAdminHospitalsPage() {
  const qc = useQueryClient();
  const hospitals = useQuery({ queryKey: ["system-admin", "hospitals"], queryFn: listHospitalProfiles });
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [codeError, setCodeError] = useState<string | null>(null);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["system-admin", "hospitals"] });
    await qc.invalidateQueries({ queryKey: ["admin", "hospitals"] });
  };

  const onError = (error: unknown) => {
    const message = getApiErrorMessage(error);
    if (/kode rs/i.test(message)) setCodeError(message);
    toast.error(message);
  };

  const create = useMutation({
    mutationFn: () =>
      createHospital({
        code: form.code,
        name: form.name,
        address: form.address,
        phone: form.phone,
        email: form.email,
        ...(form.logoUrl ? { logoUrl: form.logoUrl } : {}),
        status: form.status
      }),
    onSuccess: async () => {
      toast.success("Rumah sakit ditambahkan");
      setOpen(false);
      setForm(EMPTY_FORM);
      await refresh();
    },
    onError
  });

  const update = useMutation({
    mutationFn: (id: string) =>
      updateHospital(id, {
        name: form.name,
        address: form.address,
        phone: form.phone,
        email: form.email,
        logoUrl: form.logoUrl || null,
        status: form.status
      }),
    onSuccess: async () => {
      toast.success("Data rumah sakit disimpan");
      setOpen(false);
      setEditingId(null);
      await refresh();
    },
    onError
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setCodeError(null);
    setOpen(true);
  };

  const openEdit = (row: HospitalProfile) => {
    setEditingId(row.id);
    setForm(toForm(row));
    setCodeError(null);
    setOpen(true);
  };

  const columns: DataTableColumn<HospitalProfile>[] = [
    {
      id: "code",
      header: "Kode",
      sortable: true,
      cell: (row) => <span className="font-mono text-xs">{row.code}</span>
    },
    { id: "name", header: "Nama RS", sortable: true },
    { id: "address", header: "Alamat" },
    { id: "phone", header: "Telepon" },
    { id: "email", header: "Email" },
    {
      id: "status",
      header: "Status",
      cell: (row) => <StatusBadge status={row.status} />
    }
  ];

  const set = (key: keyof FormState, value: string) => {
    if (key === "code") setCodeError(null);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const isPending = create.isPending || update.isPending;

  return (
    <PageContainer>
      <PageHeader
        title="Rumah Sakit"
        description="Kelola profil dan status rumah sakit dalam Nathara SIMRS."
      />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base">Daftar Rumah Sakit</CardTitle>
          <Button onClick={openCreate} size="sm">Tambah RS</Button>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={hospitals.data ?? []}
            emptyMessage="Belum ada rumah sakit. Tambahkan RS untuk mulai memakai SIMRS."
            error={hospitals.isError ? getApiErrorMessage(hospitals.error) : null}
            getRowId={(row) => row.id}
            loading={hospitals.isLoading}
            onRetry={() => { void hospitals.refetch(); }}
            rowActions={(row) => (
              <Button onClick={() => openEdit(row)} size="sm" variant="outline">Ubah</Button>
            )}
            searchPlaceholder="Cari rumah sakit…"
          />
        </CardContent>
      </Card>

      {hospitals.isLoading ? <LoadingState label="Memuat rumah sakit…" /> : null}
      {hospitals.isError ? (
        <ErrorState
          message={getApiErrorMessage(hospitals.error)}
          onRetry={() => { void hospitals.refetch(); }}
        />
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Ubah Rumah Sakit" : "Tambah Rumah Sakit"}</DialogTitle>
            <DialogDescription>
              Kode RS bersifat tetap setelah dibuat. Perubahan status memengaruhi pilihan RS saat undang staf.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="hospital-code">Kode RS</Label>
              <Input
                id="hospital-code"
                disabled={Boolean(editingId)}
                onChange={(event) => set("code", event.target.value.toUpperCase())}
                placeholder="RS-CONTO"
                value={form.code}
              />
              {codeError ? <p className="text-xs text-destructive">{codeError}</p> : null}
            </div>
            <div className="space-y-1">
              <Label htmlFor="hospital-status">Status</Label>
              <Select value={form.status} onValueChange={(value) => set("status", value)}>
                <SelectTrigger id="hospital-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">AKTIF</SelectItem>
                  <SelectItem value="INACTIVE">NONAKTIF</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="hospital-name">Nama RS</Label>
              <Input id="hospital-name" onChange={(e) => set("name", e.target.value)} value={form.name} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="hospital-address">Alamat</Label>
              <Input id="hospital-address" onChange={(e) => set("address", e.target.value)} value={form.address} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="hospital-phone">Telepon</Label>
              <Input id="hospital-phone" onChange={(e) => set("phone", e.target.value)} value={form.phone} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="hospital-email">Email</Label>
              <Input id="hospital-email" type="email" onChange={(e) => set("email", e.target.value)} value={form.email} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="hospital-logo">Logo URL (opsional)</Label>
              <Input id="hospital-logo" onChange={(e) => set("logoUrl", e.target.value)} value={form.logoUrl} />
            </div>
          </div>

          <DialogFooter>
            <Button onClick={() => setOpen(false)} variant="secondary">Batal</Button>
            <Button
              disabled={isPending}
              onClick={() => {
                setCodeError(null);
                if (editingId) update.mutate(editingId);
                else create.mutate();
              }}
            >
              {isPending ? "Menyimpan…" : "Simpan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

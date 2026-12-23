/**
 * @file dashboard-hospital-profile.tsx — [SA-SIMRS-0027 / DEV-0045]
 *   halaman "Profil Rumah Sakit" untuk HOSPITAL_ADMIN (door internal).
 * @path apps/frontend-vite/src/routes/dashboard-hospital-profile.tsx
 * @description Profil RS milik sesi dari `/v1/auth/internal/hospital` (tenant
 *   ditentukan server, tanpa parameter tenant di UI/body/query). Form edit
 *   memakai Dialog + useState + useMutation, TANPA penyimpanan browser.
 *   `code` read-only; status/settings/logoUrl tetap jalur SSO.
 * @see plan/sa_simrs_0027_hospital_profile.md §FE Impact
 * @see plan/sec_simrs_0027_hospital_profile.md (F-1, F-2, F-3)
 * @see plan/dev_simrs_0054_manage_account.md (tombol "Kelola akun saya")
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Building2, Pencil, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";

import { PageContainer, PageHeader } from "@/components/shared/page";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  fetchInternalHospital,
  updateInternalHospital,
  type InternalHospitalProfile,
  type InternalHospitalProfileInput
} from "@/lib/internal-hospital-api";

type ProfileForm = {
  name: string;
  address: string;
  phone: string;
  email: string;
};

function toForm(profile: InternalHospitalProfile): ProfileForm {
  return {
    name: profile.name,
    address: profile.address,
    phone: profile.phone,
    email: profile.email
  };
}

function changedFields(base: ProfileForm, next: ProfileForm): InternalHospitalProfileInput {
  const result: InternalHospitalProfileInput = {};
  for (const key of ["name", "address", "phone", "email"] as const) {
    const value = next[key].trim();
    if (value !== base[key]) result[key] = value;
  }
  return result;
}

/** [DEV-SIMRS-0054] Tautan eksplisit "Kelola akun saya" → /dashboard/profile. */
export function ManageAccountLink() {
  const navigate = useNavigate();
  return (
    <Button asChild variant="outline" size="sm">
      <Link
        to="/dashboard/profile"
        onClick={(event) => {
          // Klik biasa PASTI membuka /dashboard/profile (Akun Saya), tanpa
          // mengandalkan komposisi event Slot + Link. Modifier/middle-click native.
          if (
            event.defaultPrevented ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          ) {
            return;
          }
          event.preventDefault();
          void navigate({ to: "/dashboard/profile" });
        }}
      >
        Kelola akun saya
      </Link>
    </Button>
  );
}

export default function DashboardHospitalProfilePage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<ProfileForm>({ name: "", address: "", phone: "", email: "" });
  const [formError, setFormError] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ["internal-hospital-profile"],
    queryFn: fetchInternalHospital,
    retry: false,
    staleTime: 30_000
  });

  const updateMutation = useMutation({
    mutationFn: (input: InternalHospitalProfileInput) => updateInternalHospital(input),
    onSuccess: () => {
      toast.success("Profil rumah sakit berhasil diperbarui");
      void queryClient.invalidateQueries({ queryKey: ["internal-hospital-profile"] });
      setFormError(null);
      setDialogOpen(false);
    },
    onError: (error: Error) => {
      const message = error.message || "Perubahan gagal disimpan. Coba lagi.";
      setFormError(message);
      toast.error(message);
    }
  });

  if (profileQuery.isLoading) {
    return (
      <PageContainer>
        <LoadingState label="Memuat profil rumah sakit..." />
      </PageContainer>
    );
  }
  if (profileQuery.isError || !profileQuery.data) {
    return (
      <PageContainer>
        <PageHeader title="Profil Rumah Sakit" />
        <ErrorState
          message="Profil rumah sakit gagal dimuat. Muat ulang halaman atau hubungi admin SIMRS."
          onRetry={() => void profileQuery.refetch()}
        />
      </PageContainer>
    );
  }

  const profile = profileQuery.data;

  function openEdit() {
    setForm(toForm(profile));
    setFormError(null);
    setDialogOpen(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = changedFields(toForm(profile), form);
    if (Object.keys(input).length === 0) {
      setFormError("Tidak ada perubahan");
      return;
    }
    setFormError(null);
    updateMutation.mutate(input);
  }

  return (
    <PageContainer>
      <PageHeader
        title="Profil Rumah Sakit"
        description="Identitas dan kontak institusi rumah sakit milik sesi Anda. Perubahan hanya dapat dilakukan oleh admin rumah sakit."
        action={
          <Button onClick={openEdit}>
            <Pencil className="mr-2 size-4" /> Ubah Profil
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4" /> Informasi Rumah Sakit
          </CardTitle>
          <CardDescription>
            Data dibaca dari pintu internal Nathara SIMRS. Kode RS bersifat read-only; status dan pengaturan sistem
            dikelola melalui administrasi SSO.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Nama Rumah Sakit</p>
            <p className="mt-1 font-medium">{profile.name}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Kode RS (read-only)</p>
            <p className="mt-1 font-medium">{profile.code}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm sm:col-span-2">
            <p className="text-muted-foreground">Alamat</p>
            <p className="mt-1 font-medium">{profile.address}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Nomor HP / Telepon</p>
            <p className="mt-1 font-medium">{profile.phone}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Email</p>
            <p className="mt-1 font-medium">{profile.email}</p>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-info/10">
        <CardContent className="flex flex-wrap items-center gap-3 p-4 text-sm text-info">
          <UserRound className="h-4 w-4 shrink-0" />
          <p className="flex-1">
            Untuk mengelola kredensial, sesi aktif, atau password akun internal Anda, buka halaman Akun Saya.
          </p>
          <ManageAccountLink />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah Profil Rumah Sakit</DialogTitle>
            <DialogDescription>
              Perubahan hanya menyentuh nama, alamat, nomor HP, dan email RS milik sesi Anda. Setiap perubahan dicatat
              di log aktivitas.
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submit}>
            <div className="grid gap-2">
              <Label htmlFor="hospital-name">Nama Rumah Sakit</Label>
              <Input
                id="hospital-name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                minLength={3}
                maxLength={120}
                required
                disabled={updateMutation.isPending}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hospital-address">Alamat</Label>
              <Input
                id="hospital-address"
                value={form.address}
                onChange={(event) => setForm((prev) => ({ ...prev, address: event.target.value }))}
                minLength={5}
                maxLength={255}
                required
                disabled={updateMutation.isPending}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hospital-phone">Nomor HP / Telepon</Label>
              <Input
                id="hospital-phone"
                value={form.phone}
                onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
                minLength={8}
                maxLength={20}
                required
                disabled={updateMutation.isPending}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hospital-email">Email</Label>
              <Input
                id="hospital-email"
                type="email"
                value={form.email}
                onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
                maxLength={120}
                required
                disabled={updateMutation.isPending}
              />
            </div>
            {formError ? (
              <p className="text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={updateMutation.isPending}
                onClick={() => setDialogOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? "Menyimpan..." : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

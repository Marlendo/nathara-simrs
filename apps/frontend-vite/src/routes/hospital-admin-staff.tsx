/**
 * @file hospital-admin-staff.tsx
 * @path apps/frontend-vite/src/routes/hospital-admin-staff.tsx
 * @description [SA-SIMRS-0023 / P0+P1] Daftar staf RS internal — READ-ONLY.
 *   Memakai DUA endpoint pintu internal (`/auth/internal/staff` +
 *   `/auth/internal/staff/assignable-roles`), BUKAN `/users` yang SSO-only.
 *   Operasi tulis staf (create/update) DITUNDA (P2) → tidak ada tombol Tambah/
 *   Ubah staf. Satu-satunya aksi: reset password yang sudah ada
 *   (`/auth/internal/password/forgot`, izin `users.write` + tenant dari sesi).
 *   Tab pasien disembunyikan: allow-list internal tidak mengembalikan PHI/MRN.
 * @see plan/sa_simrs_0023_staff_listing_internal.md §8.1, §8.2, KEPUTUSAN PM
 */

import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, Loader2, UserCog } from "lucide-react";
import { useState } from "react";

import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  forgotHospitalStaffPassword,
  listAssignableStaffRoles,
  listHospitalStaff,
  type InternalStaffUser
} from "@/lib/hospital-admin-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

const PAGE_SIZE = 20;
const ROLE_LABELS: Record<string, string> = {
  HOSPITAL_ADMIN: "Admin Rumah Sakit",
  DOCTOR: "Dokter",
  NURSE: "Perawat",
  CASHIER: "Kasir",
  PHARMACIST: "Apoteker",
  RADIOLOGIST: "Radiologi",
  LAB_ANALYST: "Lab",
  RECEPTIONIST: "Resepsionis",
  PATIENT: "Pasien"
};
const CREDENTIAL_LABELS: Record<string, string> = {
  PENDING: "Belum aktivasi",
  SET: "Password aktif",
  SSO: "Akun SSO"
};

export default function HospitalStaffPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [resetResult, setResetResult] = useState<{ name: string; link: string } | null>(null);

  const staffQuery = useQuery({
    queryKey: ["hospital-staff-internal", page, search],
    queryFn: () => listHospitalStaff({ page, limit: PAGE_SIZE, q: search || undefined })
  });

  // P1: katalog role global — dipakai untuk menampilkan role yang tersedia.
  const rolesQuery = useQuery({
    queryKey: ["hospital-assignable-roles"],
    queryFn: listAssignableStaffRoles
  });

  const resetMutation = useMutation({
    mutationFn: (user: InternalStaffUser) => forgotHospitalStaffPassword(user.id),
    onSuccess: (result, user) => {
      // Token/link tampil SEKALI di UI, tidak disimpan, tidak dicatat di log.
      setResetResult({ name: user.name, link: result.reset.link });
      toast.success("Tautan reset password dibuat — salin sekarang");
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  if (staffQuery.isLoading || rolesQuery.isLoading) {
    return <LoadingState label="Memuat data staf..." />;
  }

  if (staffQuery.isError) {
    return <ErrorState message={getApiErrorMessage(staffQuery.error)} />;
  }

  const staff = staffQuery.data ?? [];
  const roles = rolesQuery.data ?? [];
  const hasNext = staff.length === PAGE_SIZE;
  const isBusy = resetMutation.isPending;

  return (
    <div className="space-y-4">
      <PageHeader
        description="Lihat staf rumah sakit Anda dan reset passwordnya. Penambahan/perubahan staf belum tersedia."
        title="Staf Rumah Sakit"
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Role yang dapat ditetapkan</CardTitle>
          <CardDescription>
            Katalog role operasional. Perubahan role staf dibuka setelah fitur tulis disetujui.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1">
          {roles.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada role yang dapat ditetapkan.</p>
          ) : (
            roles.map((role) => (
              <Badge key={role.key} variant="outline">
                {ROLE_LABELS[role.key] ?? role.name}
              </Badge>
            ))
          )}
        </CardContent>
      </Card>

      {resetResult ? (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Tautan reset — tampil sekali</CardTitle>
            <CardDescription>
              Tautan untuk {resetResult.name} tidak ditampilkan lagi setelah halaman ini ditutup.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <code className="block break-all rounded-md bg-muted p-3 text-xs">{resetResult.link}</code>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar Staf ({staff.length})</CardTitle>
          <CardDescription>
            Hanya staf rumah sakit Anda. Data pasien dan informasi kesehatan tidak ditampilkan di halaman ini.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            aria-label="Cari staf"
            placeholder="Cari nama atau email"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />

          {staff.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Belum ada staf terdaftar.</p>
          ) : (
            staff.map((user) => (
              <div
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-muted/50 p-3"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
                    <UserCog className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-medium">{user.name}</p>
                    <p className="text-sm text-muted-foreground">{user.email}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(user.roles ?? []).map((role) => (
                        <Badge key={role.id} variant="outline">
                          {ROLE_LABELS[role.key] ?? role.name}
                        </Badge>
                      ))}
                      <Badge variant={user.status === "ACTIVE" ? "success" : "danger"}>
                        {user.status === "ACTIVE" ? "Aktif" : "Nonaktif"}
                      </Badge>
                      <Badge variant="default">
                        {CREDENTIAL_LABELS[user.credentialStatus] ?? user.credentialStatus}
                      </Badge>
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy || user.credentialStatus === "SSO"}
                  onClick={() => resetMutation.mutate(user)}
                >
                  {isBusy && resetMutation.variables?.id === user.id ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="mr-2 h-4 w-4" />
                  )}
                  Reset password
                </Button>
              </div>
            ))
          )}

          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Sebelumnya
            </Button>
            <span className="text-sm text-muted-foreground">Halaman {page}</span>
            <Button size="sm" variant="outline" disabled={!hasNext} onClick={() => setPage((p) => p + 1)}>
              Berikutnya
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

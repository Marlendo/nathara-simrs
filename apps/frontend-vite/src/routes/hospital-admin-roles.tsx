/**
 * @file hospital-admin-roles.tsx
 * @path apps/frontend-vite/src/routes/hospital-admin-roles.tsx
 * @description [SA-SIMRS-0024 / P1] Kelola KETERSEDIAAN peran RS. Tenant dari
 *   sesi internal; FE tidak mengirim hospitalId. Toggle memakai ActionDialog
 *   + useActionModal (idle/loading/success/error), tanpa penyimpanan browser/LOG.
 *   Matriks izin GLOBAL tetap milik SYSTEM_ADMIN — halaman ini HANYA toggle.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ActionDialog, ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useActionModal } from "@/hooks/use-action-modal";
import {
  listHospitalRoles,
  setHospitalRoleEnabled,
  type HospitalRoleItem
} from "@/lib/hospital-admin-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

const ROLE_LABELS: Record<string, string> = {
  HOSPITAL_ADMIN: "Admin Rumah Sakit",
  DOCTOR: "Dokter",
  NURSE: "Perawat",
  CASHIER: "Kasir",
  PHARMACIST: "Apoteker",
  RADIOLOGIST: "Radiologis",
  LAB_ANALYST: "Analis Lab",
  RECEPTIONIST: "Resepsionis",
  PATIENT: "Pasien"
};

export default function HospitalRolesPage() {
  const qc = useQueryClient();
  const [target, setTarget] = useState<HospitalRoleItem | null>(null);
  const roles = useQuery({ queryKey: ["hospital-roles"], queryFn: listHospitalRoles });

  const modal = useActionModal(
    ({ roleId, enabled }: { roleId: string; enabled: boolean }) => setHospitalRoleEnabled(roleId, enabled),
    {
      onSuccess: async (result) => {
        toast.success(result.enabled ? "Peran diaktifkan di RS Anda" : "Peran dinonaktifkan di RS Anda");
        await qc.invalidateQueries({ queryKey: ["hospital-roles"] });
        await qc.invalidateQueries({ queryKey: ["hospital-assignable-roles"] });
      }
    }
  );

  const close = () => {
    setTarget(null);
    modal.close();
  };

  const submit = () => {
    if (!target) return;
    void modal.run({ roleId: target.id, enabled: !target.enabled }).catch(() => undefined);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        description="Atur peran yang tersedia di rumah sakit Anda. Matriks izin global tetap dikelola admin sistem."
        title="Peran Rumah Sakit"
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ketersediaan peran</CardTitle>
          <CardDescription>
            Peran dinonaktifkan tidak dapat ditetapkan ke staf di RS Anda. Admin Rumah Sakit selalu aktif.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {roles.isLoading ? <LoadingState label="Memuat peran rumah sakit…" /> : null}
          {roles.isError ? (
            <ErrorState message={getApiErrorMessage(roles.error)} onRetry={() => void roles.refetch()} />
          ) : null}
          {roles.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada peran yang tersedia di RS ini.</p>
          ) : null}
          {(roles.data ?? []).map((role) => (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-muted/50 p-3"
              key={role.id}
            >
              <div>
                <p className="font-medium">{ROLE_LABELS[role.key] ?? role.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{role.key}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge variant={role.enabled ? "success" : "danger"}>
                    {role.enabled ? "Aktif" : "Nonaktif"}
                  </Badge>
                  {role.assignable ? <Badge variant="outline">Dapat ditetapkan</Badge> : null}
                  {role.pinned ? <Badge variant="default">Wajib aktif</Badge> : null}
                  <Badge variant="outline">{role.assignedCount} akun</Badge>
                </div>
              </div>
              <Button
                disabled={role.pinned || modal.isPending}
                onClick={() => {
                  setTarget(role);
                  modal.show();
                }}
                size="sm"
                variant="outline"
              >
                {role.pinned ? "Tidak dapat diubah" : role.enabled ? "Nonaktifkan" : "Aktifkan"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <ActionDialog
        cancelLabel="Batal"
        canSubmit={!target?.pinned}
        description={
          target
            ? `Status ${target.key} di RS Anda: ${target.enabled ? "aktif" : "nonaktif"}.`
            : undefined
        }
        onCancel={close}
        onSubmit={submit}
        open={modal.open}
        phase={modal.phase}
        submitLabel={target?.enabled ? "Nonaktifkan" : "Aktifkan"}
        successLabel="Tutup"
        title="Ubah ketersediaan peran"
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        {target ? (
          <div className="space-y-1 text-sm">
            <p>
              Peran: <span className="font-medium">{ROLE_LABELS[target.key] ?? target.name}</span> ({target.key})
            </p>
            <p>
              Perubahan: <span className="font-medium">{target.enabled ? "aktif → nonaktif" : "nonaktif → aktif"}</span>
            </p>
            <p className="text-muted-foreground">
              {target.enabled ? `Digunakan oleh ${target.assignedCount} akun di RS ini.` : "Peran belum digunakan di RS ini."}
            </p>
          </div>
        ) : null}
      </ActionDialog>
    </div>
  );
}

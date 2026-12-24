/**
 * @file dashboard-profile.tsx — [SA-SIMRS-0026 / FASE A] profil akun internal.
 * @path apps/frontend-vite/src/routes/dashboard-profile.tsx
 * @description Pindahan `hospital-admin-settings` (door internal). Profil dibaca
 *   HANYA dari `/auth/internal/me`; daftar/cabut sesi + ganti password memakai
 *   endpoint internal existing. NOL request ke `/auth/me` / `/auth/profile`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { KeyRound, LogOut, Shield, UserRound } from "lucide-react";
import { useReducer, useRef, useState } from "react";

import { PageContainer, PageHeader } from "@/components/shared/page";
import { EmptyState, ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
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
import { displayName } from "@/lib/display-name";
import {
  changeInternalPassword,
  fetchInternalProfile,
  listInternalSessions,
  revokeInternalSession
} from "@/lib/internal-profile-api";
import { logoutInternal } from "@/lib/auth-session";
import { ROLE_LABELS } from "@/lib/profile-api";
import {
  initialPasswordModalState,
  isPasswordModalCloseLocked,
  PASSWORD_MODAL_SUCCESS_MESSAGE,
  passwordModalAriaBusy,
  passwordModalFeedbackRole,
  passwordModalReducer
} from "@/lib/profile-password-modal";

export default function DashboardProfilePage() {
  const queryClient = useQueryClient();
  // [DEV-SIMRS-0058] Kredensial HANYA di memory komponen, dikosongkan setelah submit.
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const currentPasswordRef = useRef<HTMLInputElement>(null);
  const [passwordModal, dispatchPasswordModal] = useReducer(
    passwordModalReducer,
    undefined,
    initialPasswordModalState
  );
  const closeLocked = isPasswordModalCloseLocked(passwordModal);
  const feedbackRole = passwordModalFeedbackRole(passwordModal.status);

  const profileQuery = useQuery({
    queryKey: ["internal-profile"],
    queryFn: fetchInternalProfile,
    retry: false,
    staleTime: 60_000
  });

  const sessionsQuery = useQuery({
    queryKey: ["internal-sessions"],
    queryFn: listInternalSessions,
    retry: false,
    staleTime: 30_000
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => revokeInternalSession(id),
    onSuccess: () => {
      toast.success("Sesi berhasil dicabut");
      void queryClient.invalidateQueries({ queryKey: ["internal-sessions"] });
    },
    onError: (error: Error) => toast.error(error.message)
  });

  const passwordMutation = useMutation({
    mutationFn: () => changeInternalPassword(currentPassword, newPassword),
    onMutate: () => dispatchPasswordModal({ type: "LOADING" }),
    onSuccess: () => {
      dispatchPasswordModal({ type: "SUCCESS" });
      void queryClient.invalidateQueries({ queryKey: ["internal-sessions"] });
    },
    onError: (error: Error) =>
      dispatchPasswordModal({ type: "ERROR", message: error.message }),
    onSettled: () => {
      // Selalu hapus kredensial dari memory, baik sukses maupun error.
      setCurrentPassword("");
      setNewPassword("");
    }
  });

  const openPasswordModal = () => {
    if (closeLocked) return;
    setCurrentPassword("");
    setNewPassword("");
    dispatchPasswordModal({ type: "OPEN" });
  };

  const closePasswordModal = () => {
    if (closeLocked) return;
    setCurrentPassword("");
    setNewPassword("");
    dispatchPasswordModal({ type: "CLOSE" });
  };

  /** Kunci X / ESC / overlay / klik luar saat mutasi berjalan. */
  const lockPasswordModalClose = (event: { preventDefault: () => void }) => {
    if (closeLocked) event.preventDefault();
  };

  if (profileQuery.isLoading) {
    return (
      <PageContainer>
        <LoadingState label="Memuat profil Anda..." />
      </PageContainer>
    );
  }
  if (profileQuery.isError || !profileQuery.data) {
    return (
      <PageContainer>
        <ErrorState message="Profil internal gagal dimuat. Muat ulang halaman." />
      </PageContainer>
    );
  }

  const me = profileQuery.data;
  // [DEV-SIMRS-0055] Pertahanan FE: roles/sessions HARUS array sebelum `.map`.
  const roles = Array.isArray(me.roles) ? me.roles : [];
  const sessions = Array.isArray(sessionsQuery.data) ? sessionsQuery.data : [];

  return (
    <PageContainer>
      <PageHeader
        description="Identitas dan keamanan akun internal Anda. Data dibaca dari pintu internal Nathara SIMRS."
        title="Akun Saya"
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informasi Akun</CardTitle>
          <CardDescription>Data penugasan akun Anda (read-only).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Nama</p>
            <p className="mt-1 font-medium">{displayName(me)}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Peran</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {roles.length === 0 ? (
                <span className="font-medium">—</span>
              ) : (
                roles.map((role) => (
                  <Badge key={role} variant="outline">{ROLE_LABELS[role] ?? role}</Badge>
                ))
              )}
            </div>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Rumah Sakit</p>
            <p className="mt-1 font-medium">{me.hospital?.name ?? "—"}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Departemen</p>
            <p className="mt-1 font-medium">{me.department?.name ?? "—"}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm sm:col-span-2">
            <p className="text-muted-foreground">Login terakhir</p>
            <p className="mt-1 font-medium">
              {me.lastLoginAt
                ? format(new Date(me.lastLoginAt), "dd MMM yyyy, HH:mm", { locale: idLocale })
                : "—"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="h-4 w-4" /> Sesi Aktif
          </CardTitle>
          <CardDescription>Sesi internal milik Anda. Cabut sesi yang tidak dikenali.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {sessionsQuery.isLoading ? <LoadingState label="Memuat sesi..." /> : null}
          {sessionsQuery.isError ? <ErrorState message="Daftar sesi gagal dimuat." /> : null}
          {!sessionsQuery.isLoading && !sessionsQuery.isError && sessions.length === 0 ? (
            <EmptyState message="Tidak ada sesi aktif lain." />
          ) : null}
          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-muted/50 p-3 text-sm"
            >
              <div>
                <p className="font-medium">{session.deviceInfo || "Perangkat tidak diketahui"}</p>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(session.createdAt), "dd MMM yyyy, HH:mm", { locale: idLocale })}
                  {session.isCurrent ? " · Sesi saat ini" : ""}
                </p>
              </div>
              {!session.isCurrent ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={revokeMutation.isPending}
                  onClick={() => revokeMutation.mutate(session.id)}
                >
                  Cabut
                </Button>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" /> Ganti Password Internal
          </CardTitle>
          <CardDescription>
            Kebijakan password (minimal 12 karakter) ditegakkan server. Semua sesi lain dicabut setelah perubahan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={openPasswordModal} disabled={closeLocked}>
            <KeyRound className="mr-2 h-4 w-4" /> Ganti Password
          </Button>
        </CardContent>
      </Card>

      <Card className="bg-info/10">
        <CardContent className="flex flex-wrap items-center gap-3 p-4 text-sm text-info">
          <Shield className="h-4 w-4 shrink-0" />
          <p className="flex-1">
            Kredensial akun sistem tetap dikelola via SSO Supabase Production. Halaman ini hanya mengelola kredensial pintu internal.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void logoutInternal().then(() => window.location.assign("/login"))}
          >
            <LogOut className="mr-2 h-4 w-4" /> Keluar
          </Button>
        </CardContent>
      </Card>

      <Dialog
        open={passwordModal.open}
        onOpenChange={(open) => {
          if (!open) closePasswordModal();
        }}
      >
        <DialogContent
          className="max-w-lg"
          aria-busy={passwordModalAriaBusy(passwordModal)}
          closeDisabled={closeLocked}
          onEscapeKeyDown={lockPasswordModalClose}
          onPointerDownOutside={lockPasswordModalClose}
          onInteractOutside={lockPasswordModalClose}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            currentPasswordRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Ganti Password Internal</DialogTitle>
            <DialogDescription>
              Kebijakan password (minimal 12 karakter) ditegakkan server. Semua sesi lain dicabut setelah perubahan.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (closeLocked) return;
              passwordMutation.mutate();
            }}
          >
            <Input
              ref={currentPasswordRef}
              type="password"
              autoComplete="current-password"
              placeholder="Password saat ini"
              value={currentPassword}
              disabled={closeLocked || passwordModal.status === "success"}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="Password baru (minimal 12 karakter)"
              minLength={12}
              value={newPassword}
              disabled={closeLocked || passwordModal.status === "success"}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
            {feedbackRole ? (
              <p
                role={feedbackRole}
                className={
                  feedbackRole === "alert"
                    ? "rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    : "rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground"
                }
              >
                {feedbackRole === "alert" ? passwordModal.error : PASSWORD_MODAL_SUCCESS_MESSAGE}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={closeLocked}
                onClick={closePasswordModal}
              >
                {passwordModal.status === "success" ? "Selesai" : "Batal"}
              </Button>
              {passwordModal.status !== "success" ? (
                <Button
                  type="submit"
                  disabled={closeLocked || !currentPassword || newPassword.length < 12}
                  aria-busy={closeLocked}
                >
                  {closeLocked ? "Menyimpan…" : "Simpan"}
                </Button>
              ) : null}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

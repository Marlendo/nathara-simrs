/**
 * @file dashboard-staff.tsx
 * @path apps/frontend-vite/src/routes/dashboard-staff.tsx
 * @description [SA-SIMRS-0028 / DEV-0048] Replika UI Pengguna & Peran
 *   untuk HOSPITAL_ADMIN (pintu internal, 1 RS dari sesi): tab
 *   Pengguna | Peran, seluruh form aksi di 3 modal berstate
 *   (invite / editUser / resetPassword) memakai `adminModalReducer`.
 *   Mutasi lewat `/v1/auth/internal/staff` & `/v1/auth/internal/password/forgot`
 *   dengan CSRF double-submit (`internal-staff-api.ts`). Kolom RS OTOMATIS
 *   dari `/v1/auth/internal/hospital` (disabled, bukan Select).
 *   Tab Peran = katalog 7 role READ-ONLY. Token/link HANYA di memory.
 * @see plan/sa_simrs_0028_staff_tenant_users.md §FE Impact 2
 * @see plan/sec_simrs_0028_staff_tenant_users.md (F-1, F-2)
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useReducer, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  adminModalReducer,
  canOpenAdminModal,
  createInternalStaff,
  fetchAssignableStaffRoles,
  fetchInternalHospitalProfile,
  fetchInternalStaff,
  initialAdminModalState,
  isAdminTab,
  isModalCloseLocked,
  modalAriaBusy,
  modalFeedbackRole,
  requestStaffPasswordReset,
  updateInternalStaff,
  type AssignableRole,
  type CreateInternalStaffResult,
  type InternalStaffUser
} from "@/lib/internal-staff-api";
import { isRateLimitError, RATE_LIMIT_HINT } from "@/lib/query-retry";
import { getApiErrorMessage } from "@/lib/simrs-api";
import type { ResetPasswordResult } from "@/lib/types";
import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, LoadingState, StatusBadge, toast } from "@/components/shared/feedback";
import { FormField, FormSection } from "@/components/shared/form";
import { Badge } from "@/components/ui/badge";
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
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type EditingUser = {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "DISABLED";
  /** [SA-SIMRS-0030] Semua peran sekarang (ditampilkan) + pilihan SATU peran. */
  roles: string[];
  roleKey: string;
};

type ResetTarget = {
  id: string;
  name: string;
  isPending: boolean;
};

/** Target yang diblok server (403 role-reserved / 404 PATIENT) untuk aksi staff. */
const PROTECTED_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN", "HOSPITAL_ADMIN", "PATIENT"]);

const inviteSchema = z.object({
  email: z.string().email("Email tidak valid"),
  name: z.string().min(2, "Nama minimal 2 karakter")
});

type InviteFormValues = z.infer<typeof inviteSchema>;

function ToggleList({
  items,
  selected,
  onToggle,
  emptyLabel,
  disabled = false
}: {
  items: Array<{ key: string; label: string }>;
  selected: string[];
  onToggle: (key: string) => void;
  emptyLabel: string;
  disabled?: boolean;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  return (
    <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto rounded-md border p-3">
      {items.map((item) => (
        <label
          key={item.key}
          className={disabled ? "flex items-center gap-2 text-sm opacity-60" : "flex cursor-pointer items-center gap-2 text-sm"}
        >
          <input
            type="checkbox"
            className="size-4"
            checked={selected.includes(item.key)}
            disabled={disabled}
            onChange={() => onToggle(item.key)}
          />
          <span>{item.label}</span>
        </label>
      ))}
    </div>
  );
}

export default function DashboardStaffPage() {
  const qc = useQueryClient();

  const users = useQuery({ queryKey: ["internal-staff", "users"], queryFn: fetchInternalStaff, retry: false });
  const roles = useQuery({ queryKey: ["internal-staff", "roles"], queryFn: fetchAssignableStaffRoles, retry: false });
  const hospital = useQuery({
    queryKey: ["internal-staff", "hospital"],
    queryFn: fetchInternalHospitalProfile,
    retry: false
  });

  const [activeTab, setActiveTab] = useState<"users" | "roles">("users");
  const [modal, dispatch] = useReducer(adminModalReducer, undefined, initialAdminModalState);
  const [inviteRoles, setInviteRoles] = useState<string[]>([]);
  const [inviteResult, setInviteResult] = useState<CreateInternalStaffResult | null>(null);
  const [resetResult, setResetResult] = useState<ResetPasswordResult | null>(null);
  const [editingUser, setEditingUser] = useState<EditingUser | null>(null);
  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);

  const inviteForm = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", name: "" }
  });

  const roleOptions = useMemo(
    () => (roles.data ?? []).filter((role) => !PROTECTED_ROLE_KEYS.has(role.key.toUpperCase())),
    [roles.data]
  );
  const assignableRoleKeys = useMemo(
    () => new Set(roleOptions.map((role) => role.key)),
    [roleOptions]
  );
  const editRoleLocked = editingUser
    ? editingUser.roles.some((key) => !assignableRoleKeys.has(key))
    : false;
  const closeLocked = isModalCloseLocked(modal);
  const feedbackRole = modalFeedbackRole(modal.status);
  const hospitalName = hospital.data?.name ?? "—";

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const refreshUsers = async () => {
    await qc.invalidateQueries({ queryKey: ["internal-staff", "users"] });
  };

  useEffect(() => {
    if (!roles.data) return;
    setInviteRoles((current) => current.filter((key) => roleOptions.some((role) => role.key === key)));
  }, [roles.data, roleOptions]);

  const openModal = (kind: "invite" | "editUser" | "resetPassword") => {
    if (!canOpenAdminModal(modal, kind)) return;
    if (kind === "invite") {
      inviteForm.reset({ email: "", name: "" });
      setInviteRoles([]);
      setInviteResult(null);
    }
    dispatch({ type: "OPEN", kind });
  };

  const closeModal = () => {
    if (closeLocked) return;
    dispatch({ type: "CLOSE" });
    setEditingUser(null);
    setResetTarget(null);
    setResetResult(null);
  };

  /** Kunci X / ESC / overlay / klik luar saat mutasi berjalan. */
  const lockOutsideClose = (event: { preventDefault: () => void }) => {
    if (closeLocked) event.preventDefault();
  };

  const inviteMutation = useMutation({
    mutationFn: (values: InviteFormValues) =>
      createInternalStaff({ email: values.email, name: values.name, roleKeys: inviteRoles }),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async (result) => {
      dispatch({ type: "SUCCESS" });
      setInviteResult(result);
      setInviteRoles([]);
      inviteForm.reset({ email: "", name: "" });
      toast.success("Pengguna ditambahkan — salin tautan aktivasi sekarang");
      await refreshUsers();
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const resetMutation = useMutation({
    mutationFn: (userId: string) => requestStaffPasswordReset(userId),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async (result) => {
      dispatch({ type: "SUCCESS" });
      setResetResult(result);
      toast.success(`Password direset — ${result.revokedSessions} sesi dicabut`);
      await refreshUsers();
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const editMutation = useMutation({
    mutationFn: (value: EditingUser) =>
      updateInternalStaff(value.id, {
        name: value.name,
        email: value.email,
        status: value.status,
        roleKey: value.roleKey
      }),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async () => {
      dispatch({ type: "SUCCESS" });
      toast.success("Pengguna diperbarui");
      await refreshUsers();
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const userColumns = useMemo<DataTableColumn<InternalStaffUser>[]>(
    () => [
      { id: "name", header: "Nama", sortable: true, cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "email", header: "Email", sortable: true },
      {
        id: "roles",
        header: "Peran",
        value: (row) => row.roles.map((role) => role.key).join(", "),
        cell: (row) => (
          <div className="flex flex-wrap gap-1">
            {row.roles.map((role) => (
              <Badge key={role.key} variant="outline">
                {role.key}
              </Badge>
            ))}
          </div>
        )
      },
      {
        id: "hospitalId",
        header: "RS",
        value: () => hospitalName,
        cell: () => hospitalName
      },
      {
        id: "status",
        header: "Status",
        sortable: true,
        value: (row) => row.status,
        cell: (row) => <StatusBadge status={row.status} />
      },
      {
        id: "credentialStatus",
        header: "Kredensial",
        sortable: true,
        value: (row) => row.credentialStatus,
        cell: (row) => {
          const credential = row.credentialStatus;
          if (credential === "PENDING") return <Badge variant="warning">Belum aktivasi</Badge>;
          if (credential === "SSO") return <Badge variant="outline">SSO</Badge>;
          return <Badge variant="success">Password aktif</Badge>;
        }
      },
      {
        id: "actions",
        header: "Aksi",
        cell: (row) => {
          const protectedTarget = row.roles.some((role) => PROTECTED_ROLE_KEYS.has(role.key.toUpperCase()));
          return (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={closeLocked || protectedTarget}
                title={protectedTarget ? "Aksi tidak tersedia untuk akun ini" : undefined}
                onClick={() => {
                  const currentRoles = row.roles.map((role) => role.key);
                  setEditingUser({
                    id: row.id,
                    name: row.name,
                    email: row.email,
                    status: row.status === "DISABLED" ? "DISABLED" : "ACTIVE",
                    roles: currentRoles,
                    roleKey:
                      currentRoles.length === 1 && assignableRoleKeys.has(currentRoles[0] ?? "")
                        ? (currentRoles[0] ?? "")
                        : ""
                  });
                  openModal("editUser");
                }}
              >
                Ubah
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={closeLocked || protectedTarget || row.credentialStatus === "SSO"}
                title={protectedTarget ? "Aksi tidak tersedia untuk akun ini" : undefined}
                onClick={() => {
                  setInviteResult(null);
                  setResetResult(null);
                  setResetTarget({
                    id: row.id,
                    name: row.name,
                    isPending: row.credentialStatus === "PENDING"
                  });
                  openModal("resetPassword");
                }}
              >
                {row.credentialStatus === "PENDING" ? "Kirim tautan aktivasi" : "Reset password"}
              </Button>
            </div>
          );
        }
      }
    ],
    [assignableRoleKeys, closeLocked, hospitalName]
  );

  const roleColumns = useMemo<DataTableColumn<AssignableRole>[]>(
    () => [
      { id: "name", header: "Peran", sortable: true, cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "key", header: "Kunci", cell: (row) => <span className="font-mono text-xs">{row.key}</span> }
    ],
    []
  );

  const roleItems = roleOptions.map((role) => ({ key: role.key, label: `${role.name} (${role.key})` }));
  const loadError = [users, roles, hospital].find((query) => query.isError);

  const modalA11y = {
    "aria-busy": modalAriaBusy(modal),
    closeDisabled: closeLocked,
    onEscapeKeyDown: lockOutsideClose,
    onPointerDownOutside: lockOutsideClose,
    onInteractOutside: lockOutsideClose
  };

  const feedback = (successMessage: string) =>
    feedbackRole ? (
      <p
        role={feedbackRole}
        className={
          feedbackRole === "alert"
            ? "rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            : "rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground"
        }
      >
        {feedbackRole === "alert" ? modal.error : successMessage}
      </p>
    ) : null;

  return (
    <PageContainer>
      <PageHeader
        title="Pengguna & Peran"
        description="Kelola pengguna & peran staf RS Anda."
      />

      {inviteResult ? (
        <Card className="mt-4 border-primary">
          <CardHeader>
            <CardTitle className="text-base">Tautan aktivasi — tampil sekali</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Salin tautan di bawah sekarang. Tautan tidak akan ditampilkan lagi dan kedaluwarsa dalam 24 jam.
            </p>
            <code className="block break-all rounded-md bg-muted p-3 text-xs">{inviteResult.activation.link}</code>
            <p className="text-xs text-muted-foreground">
              Akun: {inviteResult.email} · RS: {hospitalName} · peran: {inviteResult.roles.join(", ")}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {users.isLoading || roles.isLoading || hospital.isLoading ? (
        <LoadingState label="Memuat data administrasi…" />
      ) : null}
      {loadError ? (
        <ErrorState
          message={
            isRateLimitError(loadError.error)
              ? RATE_LIMIT_HINT
              : getApiErrorMessage(loadError.error)
          }
          onRetry={() => {
            void users.refetch();
            void roles.refetch();
            void hospital.refetch();
          }}
        />
      ) : null}

      <Tabs
        className="mt-4"
        value={activeTab}
        onValueChange={(value) => {
          if (isAdminTab(value)) setActiveTab(value);
        }}
      >
        <TabsList aria-label="Pengguna dan Peran">
          <TabsTrigger value="users">Pengguna</TabsTrigger>
          <TabsTrigger value="roles">Peran</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <div className="flex justify-end">
            <Button disabled={closeLocked} onClick={() => openModal("invite")}>
              Tambah pengguna
            </Button>
          </div>
          {users.data ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pengguna</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={userColumns}
                  data={users.data}
                  emptyMessage="Belum ada pengguna."
                  getRowId={(row) => row.id}
                  searchPlaceholder="Cari pengguna…"
                />
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="roles" className="space-y-4">
          {roles.data ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Peran</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={roleColumns}
                  data={roles.data}
                  emptyMessage="Belum ada peran."
                  getRowId={(row) => row.key}
                  searchPlaceholder="Cari peran…"
                />
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>

      {/* Modal: Tambah pengguna */}
      <Dialog
        open={modal.kind === "invite"}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="max-w-lg" {...modalA11y}>
          <DialogHeader>
            <DialogTitle>Tambah pengguna</DialogTitle>
            <DialogDescription>
              Tambah staf RS Anda. Tautan aktivasi hanya tampil sekali setelah pengguna dibuat.
            </DialogDescription>
          </DialogHeader>
          <Form {...inviteForm}>
            <form
              className="space-y-4"
              onSubmit={inviteForm.handleSubmit((values) => inviteMutation.mutate(values))}
            >
              <FormSection title="Data akun" columns={1}>
                <FormField control={inviteForm.control} name="email" label="Email" required>
                  {(field) => <Input {...field} type="email" disabled={closeLocked} />}
                </FormField>
                <FormField control={inviteForm.control} name="name" label="Nama" required>
                  {(field) => <Input {...field} disabled={closeLocked} />}
                </FormField>
                <div className="space-y-1">
                  <Label htmlFor="invite-hospital">Rumah Sakit</Label>
                  <Input id="invite-hospital" value={hospitalName} disabled readOnly />
                </div>
              </FormSection>
              <div className="space-y-2">
                <p className="text-sm font-medium">Peran (pilih satu atau lebih)</p>
                <ToggleList
                  items={roleItems}
                  selected={inviteRoles}
                  onToggle={(key) => setInviteRoles((current) => toggle(current, key))}
                  emptyLabel="Belum ada peran yang bisa dipilih."
                  disabled={closeLocked}
                />
              </div>
              {modal.kind === "invite" ? feedback("Pengguna ditambahkan — salin tautan aktivasi yang tampil di halaman") : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={closeLocked}
                  onClick={closeModal}
                >
                  {modal.status === "success" ? "Selesai" : "Batal"}
                </Button>
                {modal.status !== "success" && inviteRoles.length > 0 ? (
                  <Button type="submit" disabled={closeLocked} aria-busy={closeLocked}>
                    {closeLocked ? "Menyimpan…" : "Simpan"}
                  </Button>
                ) : null}
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Modal: Ubah Pengguna */}
      <Dialog
        open={modal.kind === "editUser"}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="max-w-lg" {...modalA11y}>
          <DialogHeader>
            <DialogTitle>Ubah Pengguna</DialogTitle>
            <DialogDescription>
              Perubahan nama, email, status, dan satu peran hanya berlaku untuk staf RS Anda.
            </DialogDescription>
          </DialogHeader>
          {editingUser ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="edit-user-name">Nama</Label>
                <Input
                  id="edit-user-name"
                  value={editingUser.name}
                  disabled={closeLocked}
                  onChange={(event) => setEditingUser({ ...editingUser, name: event.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-user-email">Email</Label>
                <Input
                  id="edit-user-email"
                  type="email"
                  value={editingUser.email}
                  disabled={closeLocked}
                  onChange={(event) => setEditingUser({ ...editingUser, email: event.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-user-status">Status</Label>
                <Select
                  value={editingUser.status}
                  disabled={closeLocked}
                  onValueChange={(value) =>
                    setEditingUser({ ...editingUser, status: value as "ACTIVE" | "DISABLED" })
                  }
                >
                  <SelectTrigger id="edit-user-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">AKTIF</SelectItem>
                    <SelectItem value="DISABLED">NONAKTIF</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Peran sekarang</Label>
                <div className="flex flex-wrap gap-1">
                  {editingUser.roles.length > 0 ? (
                    editingUser.roles.map((key) => (
                      <Badge key={key} variant="outline">
                        {key}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">Tidak ada peran</span>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-user-role">Peran (pilih satu)</Label>
                <Select
                  value={editingUser.roleKey}
                  disabled={closeLocked || editRoleLocked}
                  onValueChange={(value) =>
                    setEditingUser({ ...editingUser, roleKey: value })
                  }
                >
                  <SelectTrigger id="edit-user-role">
                    <SelectValue placeholder="Pilih peran" />
                  </SelectTrigger>
                  <SelectContent>
                    {roleItems.map((item) => (
                      <SelectItem key={item.key} value={item.key}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {editRoleLocked ? (
                  <p className="text-xs text-muted-foreground">Peran dikelola admin sistem.</p>
                ) : null}
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-user-hospital">Rumah Sakit</Label>
                <Input id="edit-user-hospital" value={hospitalName} disabled readOnly />
              </div>
            </div>
          ) : null}
          {modal.kind === "editUser" ? feedback("Pengguna diperbarui") : null}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={closeLocked}
              onClick={closeModal}
            >
              {modal.status === "success" ? "Selesai" : "Batal"}
            </Button>
            {modal.status !== "success" ? (
              <Button
                type="button"
                disabled={
                  closeLocked ||
                  editRoleLocked ||
                  !editingUser?.name ||
                  !editingUser?.email ||
                  editingUser?.roleKey === ""
                }
                aria-busy={closeLocked}
                onClick={() => { if (editingUser) editMutation.mutate(editingUser); }}
              >
                {closeLocked ? "Menyimpan…" : "Simpan"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Reset password / kirim ulang tautan aktivasi (tautan sekali tampil di memory) */}
      <Dialog
        open={modal.kind === "resetPassword"}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="max-w-lg" {...modalA11y}>
          <DialogHeader>
            <DialogTitle>{resetTarget?.isPending ? "Kirim tautan aktivasi" : "Reset password"}</DialogTitle>
            <DialogDescription>
              Semua sesi lama akan dicabut. Tautan baru hanya tampil sekali dan berlaku 24 jam.
            </DialogDescription>
          </DialogHeader>
          {modal.status === "success" && resetResult ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Semua sesi lama telah dicabut dan tautan sebelumnya sudah tidak berlaku. Salin tautan sekarang;
                tautan tidak akan ditampilkan lagi.
              </p>
              <code className="block break-all rounded-md bg-muted p-3 text-xs">
                {resetResult.reset.link}
              </code>
            </div>
          ) : null}
          {modal.kind === "resetPassword" ? feedback("Password direset — tautan baru tampil sekali di atas") : null}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={closeLocked}
              onClick={closeModal}
            >
              {modal.status === "success" ? "Selesai" : "Batal"}
            </Button>
            {modal.status !== "success" ? (
              <Button
                type="button"
                disabled={closeLocked || !resetTarget}
                aria-busy={closeLocked}
                onClick={() => { if (resetTarget) resetMutation.mutate(resetTarget.id); }}
              >
                {closeLocked ? "Menyimpan…" : "Simpan"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

/**
 * @file admin.tsx
 * @path apps/frontend-vite/src/routes/admin.tsx
 * @description [F4] Pengguna & Peran — admin SSO mengundang staf internal
 *   (hospital select + role multi-select), melihat tautan aktivasi SEKALI,
 *   mereset password, dan mengelola master peran + matriks permission.
 *   Panel disajikan sebagai TAB (Pengguna | Peran); seluruh form aksi berada
 *   di MODAL dengan state idle/loading/success/error (memory-only).
 *   TIDAK ada password default, TIDAK ada user demo, TIDAK ada token di JS storage.
 * @see plan/sa_simrs_0020_f1_contract.md §5, §6.1, §7
 * @see plan/dev_simrs_0047_users_roles_tabs_modal.md
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useReducer, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  adminModalReducer,
  canOpenAdminModal,
  initialAdminModalState,
  isAdminTab,
  isModalCloseLocked,
  modalAriaBusy,
  modalFeedbackRole
} from "@/lib/admin/users-roles-ui";
import { isRateLimitError, RATE_LIMIT_HINT } from "@/lib/query-retry";
import {
  createAdminRole,
  getApiErrorMessage,
  inviteUser,
  listAdminRoles,
  listHospitals,
  listPermissions,
  listUsers,
  resetUserPassword,
  setAdminRolePermissions,
  updateUser
} from "@/lib/simrs-api";
import { useAuthMe } from "@/lib/use-auth-me";
import type {
  InviteUserResult,
  Permission,
  ResetPasswordResult,
  Role,
  User
} from "@/lib/types";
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
  hospitalId: string;
};

type ResetTarget = {
  id: string;
  name: string;
  isPending: boolean;
};

/** Reserved milik principal SSO — tidak bisa dibuat/dihapus lewat UI. */
const RESERVED_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN"]);

const inviteSchema = z.object({
  email: z.string().email("Email tidak valid"),
  name: z.string().min(2, "Nama minimal 2 karakter"),
  hospitalId: z.string().optional()
});

const createRoleSchema = z.object({
  key: z.string().min(2, "Kunci minimal 2 karakter"),
  name: z.string().min(2, "Nama minimal 2 karakter"),
  description: z.string().optional()
});

type InviteFormValues = z.infer<typeof inviteSchema>;
type CreateRoleFormValues = z.infer<typeof createRoleSchema>;

function permissionsOf(role: Role | undefined): string[] {
  return (role?.permissions ?? []).map((grant) => grant.permission.key).sort();
}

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

export default function AdminPage() {
  const qc = useQueryClient();

  const users = useQuery({ queryKey: ["admin", "users"], queryFn: listUsers });
  const roles = useQuery({ queryKey: ["admin", "roles"], queryFn: listAdminRoles });
  const permissions = useQuery({ queryKey: ["admin", "permissions"], queryFn: listPermissions });
  const hospitals = useQuery({ queryKey: ["admin", "hospitals"], queryFn: listHospitals });
  // SA-0025: profil diambil dari SATU query bersama layout, bukan query axios
  // SSO-only yang selalu 401 untuk internal + memicu probe/retry.
  const me = useAuthMe();
  /** [Batch 2 / K7] Select RS di halaman edit HANYA untuk principal ADMIN_SSO. */
  const isSsoAdmin = me.data?.ssoPrincipal === "ADMIN_SSO";

  const [activeTab, setActiveTab] = useState<"users" | "roles">("users");
  const [modal, dispatch] = useReducer(adminModalReducer, undefined, initialAdminModalState);
  const [inviteRoles, setInviteRoles] = useState<string[]>([]);
  const [newRolePermissions, setNewRolePermissions] = useState<string[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [assignedPermissions, setAssignedPermissions] = useState<string[]>([]);
  const [inviteResult, setInviteResult] = useState<InviteUserResult | null>(null);
  const [resetResult, setResetResult] = useState<ResetPasswordResult | null>(null);
  const [editingUser, setEditingUser] = useState<EditingUser | null>(null);
  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);

  const inviteForm = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", name: "", hospitalId: "" }
  });
  const roleForm = useForm<CreateRoleFormValues>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: { key: "", name: "", description: "" }
  });

  const roleOptions = useMemo(
    () => (roles.data ?? []).filter((role) => !RESERVED_ROLE_KEYS.has(role.key.toUpperCase())),
    [roles.data]
  );
  const activeRoleId = selectedRoleId || roleOptions[0]?.id || "";
  const closeLocked = isModalCloseLocked(modal);
  const feedbackRole = modalFeedbackRole(modal.status);

  useEffect(() => {
    const role = (roles.data ?? []).find((item) => item.id === activeRoleId);
    setAssignedPermissions(permissionsOf(role));
  }, [activeRoleId, roles.data]);

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const refreshUsers = async () => {
    await qc.invalidateQueries({ queryKey: ["admin", "users"] });
  };

  const openModal = (kind: NonNullable<typeof modal.kind>, roleId?: string) => {
    if (!canOpenAdminModal(modal, kind)) return;
    if (kind === "invite") {
      inviteForm.reset({ email: "", name: "", hospitalId: "" });
      setInviteRoles([]);
    }
    if (kind === "createRole") {
      roleForm.reset({ key: "", name: "", description: "" });
      setNewRolePermissions([]);
    }
    if (kind === "editPermissions") {
      const targetRoleId = roleId ?? activeRoleId;
      setSelectedRoleId(targetRoleId);
      setAssignedPermissions(permissionsOf((roles.data ?? []).find((r) => r.id === targetRoleId)));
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
      inviteUser({
        email: values.email,
        name: values.name,
        roleKeys: inviteRoles,
        ...(values.hospitalId ? { hospitalId: values.hospitalId } : {})
      }),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async (result) => {
      dispatch({ type: "SUCCESS" });
      setInviteResult(result);
      setInviteRoles([]);
      inviteForm.reset({ email: "", name: "", hospitalId: "" });
      toast.success("Undangan dibuat — salin tautan aktivasi sekarang");
      await refreshUsers();
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const resetMutation = useMutation({
    mutationFn: (userId: string) => resetUserPassword(userId),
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
      updateUser(value.id, {
        name: value.name,
        email: value.email,
        status: value.status,
        ...(isSsoAdmin && value.hospitalId ? { hospitalId: value.hospitalId } : {})
      }),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async () => {
      dispatch({ type: "SUCCESS" });
      toast.success("Pengguna diperbarui — sesi lama dicabut bila RS diubah");
      await refreshUsers();
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const roleMutation = useMutation({
    mutationFn: async (values: CreateRoleFormValues) => {
      const created = await createAdminRole(values);
      if (newRolePermissions.length) await setAdminRolePermissions(created.id, newRolePermissions);
      return created;
    },
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async () => {
      dispatch({ type: "SUCCESS" });
      setNewRolePermissions([]);
      roleForm.reset({ key: "", name: "", description: "" });
      toast.success("Peran dan izinnya disimpan");
      await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const assignMutation = useMutation({
    mutationFn: () => setAdminRolePermissions(activeRoleId, assignedPermissions),
    onMutate: () => dispatch({ type: "LOADING" }),
    onSuccess: async () => {
      dispatch({ type: "SUCCESS" });
      toast.success("Izin peran diperbarui (default deny untuk yang tidak dicentang)");
      await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
    },
    onError: (error) => {
      dispatch({ type: "ERROR", message: getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  const userColumns = useMemo<DataTableColumn<User>[]>(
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
        value: (row) => hospitals.data?.find((h) => h.id === row.hospitalId)?.name ?? "—",
        cell: (row) => hospitals.data?.find((h) => h.id === row.hospitalId)?.name ?? "—"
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
        value: (row) => row.credentialStatus ?? "SET",
        cell: (row) => {
          const credential = row.credentialStatus ?? "SET";
          if (credential === "PENDING") return <Badge variant="warning">Belum aktivasi</Badge>;
          if (credential === "SSO") return <Badge variant="outline">SSO</Badge>;
          return <Badge variant="success">Password aktif</Badge>;
        }
      },
      {
        id: "actions",
        header: "Aksi",
        cell: (row) => (
          <div className="flex flex-wrap justify-end gap-2">
            {isSsoAdmin ? (
              <Button
                size="sm"
                variant="outline"
                disabled={closeLocked}
                onClick={() => {
                  setEditingUser({
                    id: row.id,
                    name: row.name,
                    email: row.email,
                    status: row.status,
                    hospitalId: row.hospitalId ?? ""
                  });
                  openModal("editUser");
                }}
              >
                Ubah
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={closeLocked}
              onClick={() => {
                setInviteResult(null);
                setResetResult(null);
                setResetTarget({
                  id: row.id,
                  name: row.name,
                  isPending: (row.credentialStatus ?? "SET") === "PENDING"
                });
                openModal("resetPassword");
              }}
            >
              {row.credentialStatus === "PENDING" ? "Kirim tautan aktivasi" : "Reset password"}
            </Button>
          </div>
        )
      }
    ],
    [closeLocked, hospitals.data, isSsoAdmin]
  );

  const roleColumns = useMemo<DataTableColumn<Role>[]>(
    () => [
      { id: "name", header: "Peran", sortable: true, cell: (row) => <span className="font-medium">{row.name}</span> },
      { id: "key", header: "Kunci", cell: (row) => <span className="font-mono text-xs">{row.key}</span> },
      {
        id: "permissions",
        header: "Izin",
        align: "right",
        value: (row) => row.permissions?.length ?? 0,
        cell: (row) => `${row.permissions?.length ?? 0} izin`
      },
      {
        id: "actions",
        header: "Aksi",
        align: "right",
        cell: (row) => (
          <Button
            size="sm"
            variant="outline"
            disabled={closeLocked}
            onClick={() => openModal("editPermissions", row.id)}
          >
            Ubah izin
          </Button>
        )
      }
    ],
    [closeLocked]
  );

  const permissionItems = (permissions.data ?? []).map((permission: Permission) => ({
    key: permission.key,
    label: permission.key
  }));
  const roleItems = roleOptions.map((role) => ({ key: role.key, label: `${role.name} (${role.key})` }));
  const hospitalItems = hospitals.data ?? [];
  const adminError = [users, roles, permissions, hospitals].find((query) => query.isError);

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
        description="Undang staf internal, kelola peran dan izin akses Nathara SIMRS."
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
              Akun: {inviteResult.email} · RS: {inviteResult.hospitalId ?? "default"} · peran:{" "}
              {inviteResult.roles.join(", ") || "(tanpa peran)"}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {users.isLoading || roles.isLoading || permissions.isLoading || hospitals.isLoading ? (
        <LoadingState label="Memuat data administrasi…" />
      ) : null}
      {adminError ? (
        <ErrorState
          message={
            isRateLimitError(adminError.error)
              ? RATE_LIMIT_HINT
              : getApiErrorMessage(adminError.error)
          }
          onRetry={() => {
            void users.refetch();
            void roles.refetch();
            void permissions.refetch();
            void hospitals.refetch();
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
          {users.data && roles.data && permissions.data ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pengguna</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={userColumns}
                  data={users.data ?? []}
                  emptyMessage="Belum ada pengguna."
                  getRowId={(row) => row.id}
                  searchPlaceholder="Cari pengguna…"
                />
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="roles" className="space-y-4">
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={closeLocked || !activeRoleId}
              onClick={() => openModal("editPermissions")}
            >
              Ubah izin peran
            </Button>
            <Button disabled={closeLocked} onClick={() => openModal("createRole")}>
              Tambah peran
            </Button>
          </div>
          {users.data && roles.data && permissions.data ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Peran</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={roleColumns}
                  data={roles.data ?? []}
                  emptyMessage="Belum ada peran."
                  getRowId={(row) => row.id}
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
              Undang staf internal. Tautan aktivasi hanya tampil sekali setelah undangan dibuat.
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
                <FormField
                  control={inviteForm.control}
                  name="hospitalId"
                  label="Rumah sakit"
                  description="Kosongkan untuk memakai rumah sakit aktif pertama"
                >
                  {(field) => (
                    <Select
                      value={field.value || undefined}
                      onValueChange={field.onChange}
                      disabled={closeLocked}
                    >
                      <SelectTrigger id="invite-hospital">
                        <SelectValue placeholder="RS aktif pertama (default)" />
                      </SelectTrigger>
                      <SelectContent>
                        {hospitalItems.map((hospital) => (
                          <SelectItem key={hospital.id} value={hospital.id}>
                            {hospital.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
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
              {modal.kind === "invite" ? feedback("Undangan dibuat — salin tautan aktivasi yang tampil di halaman") : null}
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
                  <Button type="submit" disabled={closeLocked} aria-busy={closeLocked}>
                    {closeLocked ? "Menyimpan…" : "Simpan"}
                  </Button>
                ) : null}
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Modal: Tambah peran */}
      <Dialog
        open={modal.kind === "createRole"}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="max-w-lg" {...modalA11y}>
          <DialogHeader>
            <DialogTitle>Tambah peran</DialogTitle>
            <DialogDescription>
              Buat peran baru beserta izin awalnya. Izin yang tidak dicentang mengikuti default deny.
            </DialogDescription>
          </DialogHeader>
          <Form {...roleForm}>
            <form
              className="space-y-4"
              onSubmit={roleForm.handleSubmit((values) => roleMutation.mutate(values))}
            >
              <FormSection title="Data peran" columns={1}>
                <FormField control={roleForm.control} name="key" label="Kunci peran" required>
                  {(field) => <Input {...field} placeholder="DOCTOR" disabled={closeLocked} />}
                </FormField>
                <FormField control={roleForm.control} name="name" label="Nama peran" required>
                  {(field) => <Input {...field} placeholder="Dokter" disabled={closeLocked} />}
                </FormField>
                <FormField control={roleForm.control} name="description" label="Deskripsi">
                  {(field) => <Input {...field} value={field.value ?? ""} disabled={closeLocked} />}
                </FormField>
              </FormSection>
              <div className="space-y-2">
                <p className="text-sm font-medium">Izin awal (tidak dicentang = default deny)</p>
                <ToggleList
                  items={permissionItems}
                  selected={newRolePermissions}
                  onToggle={(key) => setNewRolePermissions((current) => toggle(current, key))}
                  emptyLabel="Belum ada katalog izin."
                  disabled={closeLocked}
                />
              </div>
              {modal.kind === "createRole" ? feedback("Peran dan izinnya disimpan") : null}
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
                  <Button type="submit" disabled={closeLocked} aria-busy={closeLocked}>
                    {closeLocked ? "Menyimpan…" : "Simpan"}
                  </Button>
                ) : null}
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Modal: Ubah izin peran */}
      <Dialog
        open={modal.kind === "editPermissions"}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="max-w-lg" {...modalA11y}>
          <DialogHeader>
            <DialogTitle>Ubah izin peran</DialogTitle>
            <DialogDescription>
              Izin yang tidak dicentang akan dicabut (default deny untuk peran ini).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="assign-role">Peran</Label>
              <Select
                value={activeRoleId || undefined}
                onValueChange={setSelectedRoleId}
                disabled={closeLocked || modal.status === "success"}
              >
                <SelectTrigger id="assign-role">
                  <SelectValue placeholder="Pilih peran" />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ToggleList
              items={permissionItems}
              selected={assignedPermissions}
              onToggle={(key) => setAssignedPermissions((current) => toggle(current, key))}
              emptyLabel="Belum ada katalog izin."
              disabled={closeLocked}
            />
            {modal.kind === "editPermissions"
              ? feedback("Izin peran diperbarui (default deny untuk yang tidak dicentang)")
              : null}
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
                  disabled={closeLocked || !activeRoleId}
                  aria-busy={closeLocked}
                  onClick={() => assignMutation.mutate()}
                >
                  {closeLocked ? "Menyimpan…" : "Simpan"}
                </Button>
              ) : null}
            </DialogFooter>
          </div>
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
              Memindahkan RS mencabut semua sesi pengguna tersebut. Perubahan RS hanya tersedia untuk admin SSO.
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
              {isSsoAdmin ? (
                <div className="space-y-1">
                  <Label htmlFor="edit-user-hospital">Rumah Sakit</Label>
                  <Select
                    value={editingUser.hospitalId || undefined}
                    disabled={closeLocked}
                    onValueChange={(value) => setEditingUser({ ...editingUser, hospitalId: value })}
                  >
                    <SelectTrigger id="edit-user-hospital">
                      <SelectValue placeholder="Tanpa RS" />
                    </SelectTrigger>
                    <SelectContent>
                      {hospitalItems.map((hospital) => (
                        <SelectItem key={hospital.id} value={hospital.id}>
                          {hospital.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          ) : null}
          {modal.kind === "editUser" ? feedback("Pengguna diperbarui — sesi lama dicabut bila RS diubah") : null}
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
                disabled={closeLocked || !editingUser?.name || !editingUser?.email}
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

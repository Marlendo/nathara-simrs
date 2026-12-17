/**
 * @file admin.tsx
 * @path apps/frontend-vite/src/routes/admin.tsx
 * @description [F4 + SA-SIMRS-0024] Pengguna & Peran — admin SSO mengundang
 *   HANYA `HOSPITAL_ADMIN` dengan RS WAJIB, melihat tautan aktivasi SEKALI di
 *   dalam modal, mereset password, dan mengelola katalog peran + matriks izin
 *   GLOBAL (tetap SYSTEM_ADMIN). Semua kartu aksi → ActionDialog/useActionModal
 *   (idle/loading/success/error). TANPA password default, user demo, storage,
 *   history, atau console untuk tautan sekali-tampil.
 * @see plan/sa_simrs_0024_hospital_admin_defaults.md §4, §FE
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ActionDialog, ErrorState, LoadingState, StatusBadge, toast } from "@/components/shared/feedback";
import { FormField, FormSection } from "@/components/shared/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useActionModal } from "@/hooks/use-action-modal";
import {
  createAdminRole,
  fetchMe,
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
import type { Permission, Role, User } from "@/lib/types";

type EditingUser = {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "DISABLED";
  hospitalId: string;
};

type ResetTarget = { id: string; name: string; email: string };

/** Reserved milik principal SSO — tidak bisa dibuat/dihapus lewat UI. */
const RESERVED_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN"]);
/** [SA-SIMRS-0024] SATU-SATUNYA peran yang bisa dibuat admin SSO. */
const SSO_INVITE_ROLE_KEY = "HOSPITAL_ADMIN";

const inviteSchema = z.object({
  email: z.string().email("Email tidak valid"),
  name: z.string().min(2, "Nama minimal 2 karakter"),
  hospitalId: z.string().min(1, "Rumah sakit wajib dipilih")
});

const createRoleSchema = z.object({
  key: z.string().min(2, "Kunci minimal 2 karakter"),
  name: z.string().min(2, "Nama minimal 2 karakter"),
  description: z.string().optional()
});

type InviteFormValues = z.infer<typeof inviteSchema>;
type CreateRoleFormValues = z.infer<typeof createRoleSchema>;

function ToggleList({
  items,
  selected,
  onToggle,
  emptyLabel
}: {
  items: Array<{ key: string; label: string }>;
  selected: string[];
  onToggle: (key: string) => void;
  emptyLabel: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  return (
    <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto rounded-md border p-3">
      {items.map((item) => (
        <label className="flex cursor-pointer items-center gap-2 text-sm" key={item.key}>
          <input
            checked={selected.includes(item.key)}
            className="size-4"
            onChange={() => onToggle(item.key)}
            type="checkbox"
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
  const me = useQuery({ queryKey: ["auth-me"], queryFn: fetchMe });
  /** [Batch 2 / K7] Select RS di halaman edit HANYA untuk principal ADMIN_SSO. */
  const isSsoAdmin = me.data?.ssoPrincipal === "ADMIN_SSO";

  const [newRolePermissions, setNewRolePermissions] = useState<string[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [assignedPermissions, setAssignedPermissions] = useState<string[]>([]);
  const [editingUser, setEditingUser] = useState<EditingUser | null>(null);
  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);
  const [copied, setCopied] = useState(false);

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
  const activeHospitals = (hospitals.data ?? []).filter((hospital) => hospital.status === "ACTIVE");
  const preselectHospitalId = activeHospitals.length === 1 ? activeHospitals[0]!.id : "";

  const refreshUsers = async () => {
    await qc.invalidateQueries({ queryKey: ["admin", "users"] });
  };

  // ── [SA-SIMRS-0024] Semua aksi memakai SATU state machine modal ──────────
  const inviteModal = useActionModal(
    (values: InviteFormValues) =>
      inviteUser({
        email: values.email,
        name: values.name,
        roleKeys: [SSO_INVITE_ROLE_KEY],
        hospitalId: values.hospitalId
      }),
    { onSuccess: refreshUsers }
  );
  const resetModal = useActionModal((userId: string) => resetUserPassword(userId), {
    onSuccess: refreshUsers
  });
  const editModal = useActionModal(
    (value: EditingUser) =>
      updateUser(value.id, {
        name: value.name,
        email: value.email,
        status: value.status,
        ...(isSsoAdmin && value.hospitalId ? { hospitalId: value.hospitalId } : {})
      }),
    {
      onSuccess: async () => {
        toast.success("Pengguna diperbarui — sesi lama dicabut bila RS diubah");
        setEditingUser(null);
        await refreshUsers();
      }
    }
  );
  const roleModal = useActionModal(
    async (values: CreateRoleFormValues) => {
      const created = await createAdminRole(values);
      if (newRolePermissions.length) await setAdminRolePermissions(created.id, newRolePermissions);
      return created;
    },
    {
      onSuccess: async () => {
        setNewRolePermissions([]);
        roleForm.reset({ key: "", name: "", description: "" });
        toast.success("Peran dan izinnya disimpan");
        await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
      }
    }
  );
  const assignModal = useActionModal(
    (_: void) => setAdminRolePermissions(activeRoleId, assignedPermissions),
    {
      onSuccess: async () => {
        toast.success("Izin peran diperbarui (default deny untuk yang tidak dicentang)");
        await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
      },
      // Aksi ini tidak punya modal sendiri — error tetap terbaca via toast.
      onError: (error) => toast.error(getApiErrorMessage(error))
    }
  );

  const showInvite = () => {
    setCopied(false);
    inviteForm.reset({ email: "", name: "", hospitalId: preselectHospitalId });
    inviteModal.show();
  };
  const showReset = (user: User) => {
    setResetTarget({ id: user.id, name: user.name, email: user.email });
    resetModal.show();
  };
  const showEdit = (user: User) => {
    setEditingUser({
      id: user.id,
      name: user.name,
      email: user.email,
      status: user.status as "ACTIVE" | "DISABLED",
      hospitalId: user.hospitalId ?? ""
    });
    editModal.show();
  };
  const showRole = () => {
    setNewRolePermissions([]);
    roleForm.reset({ key: "", name: "", description: "" });
    roleModal.show();
  };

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
              <Button disabled={editModal.isPending} onClick={() => showEdit(row)} size="sm" variant="outline">
                Ubah
              </Button>
            ) : null}
            <Button disabled={resetModal.isPending} onClick={() => showReset(row)} size="sm" variant="outline">
              {row.credentialStatus === "PENDING" ? "Kirim tautan aktivasi" : "Reset password"}
            </Button>
          </div>
        )
      }
    ],
    [editModal.isPending, resetModal.isPending, hospitals.data, isSsoAdmin]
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
      }
    ],
    []
  );

  const permissionItems = (permissions.data ?? []).map((permission: Permission) => ({
    key: permission.key,
    label: permission.key
  }));
  const hospitalItems = activeHospitals;
  const adminError = [users, roles, permissions, hospitals].find((query) => query.isError);

  return (
    <PageContainer>
      <PageHeader
        description="Undang Admin Rumah Sakit, kelola katalog peran dan izin akses Nathara SIMRS."
        title="Pengguna & Peran"
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tambah pengguna</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Admin sistem hanya dapat membuat akun <strong>Admin Rumah Sakit</strong> yang terikat satu rumah sakit.
              Peran klinis dikelola admin RS di area rumah sakit.
            </p>
            <Button onClick={showInvite} type="button">Tambah pengguna</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tambah peran</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Katalog peran global dikelola admin sistem. Role baru otomatis tersedia di semua rumah sakit.
            </p>
            <Button onClick={showRole} type="button">Tambah peran</Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Ubah izin peran</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Select onValueChange={setSelectedRoleId} value={activeRoleId || undefined}>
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
          <ToggleList
            emptyLabel="Belum ada katalog izin."
            items={permissionItems}
            onToggle={(key) => setAssignedPermissions((current) =>
              current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
            )}
            selected={assignedPermissions}
          />
          <Button disabled={assignModal.isPending || !activeRoleId} onClick={() => {
            void assignModal.run(undefined).catch(() => undefined);
          }} type="button">
            {assignModal.isPending ? "Menyimpan…" : "Terapkan izin"}
          </Button>
        </CardContent>
      </Card>

      {users.isLoading || roles.isLoading || permissions.isLoading || hospitals.isLoading ? (
        <LoadingState label="Memuat data administrasi…" />
      ) : null}
      {adminError ? (
        <ErrorState
          message={getApiErrorMessage(adminError.error)}
          onRetry={() => {
            void users.refetch();
            void roles.refetch();
            void permissions.refetch();
            void hospitals.refetch();
          }}
        />
      ) : null}

      {users.data && roles.data && permissions.data ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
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
        </div>
      ) : null}

      {/* Undang HOSPITAL_ADMIN — RS wajib, tautan hanya di memory modal. */}
      <ActionDialog
        cancelLabel="Batal"
        description="Akun Admin Rumah Sakit harus terikat satu rumah sakit. Tautan aktivasi tampil sekali."
        onCancel={() => { setCopied(false); inviteModal.close(); }}
        onOpenChange={(open) => { if (!open) { setCopied(false); inviteModal.close(); } }}
        onSubmit={inviteForm.handleSubmit((values) => {
          void inviteModal.run(values).catch(() => undefined);
        })}
        open={inviteModal.open}
        phase={inviteModal.phase}
        submitLabel="Tambah pengguna"
        success={
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Salin tautan sekarang. Tautan tidak ditampilkan lagi setelah modal ditutup dan berlaku 24 jam.
            </p>
            <code className="block break-all rounded-md bg-muted p-3 text-xs">{inviteModal.result?.activation.link}</code>
            <p className="text-xs text-muted-foreground">
              Akun: {inviteModal.result?.email} · RS: {inviteModal.result?.hospitalId ?? "—"} · peran:{" "}
              {inviteModal.result?.roles.join(", ") || "—"}
            </p>
            <Button
              disabled={!inviteModal.result?.activation.link}
              onClick={() => {
                const link = inviteModal.result?.activation.link;
                if (link) void navigator.clipboard.writeText(link).then(() => setCopied(true));
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {copied ? "Tersalin" : "Salin tautan"}
            </Button>
          </div>
        }
        title="Tambah pengguna"
      >
        <Form {...inviteForm}>
          <form onSubmit={inviteForm.handleSubmit((values) => {
            void inviteModal.run(values).catch(() => undefined);
          })}>
            <FormSection columns={1} title="Data akun">
              <FormField control={inviteForm.control} label="Email" name="email" required>
                {(field) => <Input {...field} type="email" />}
              </FormField>
              <FormField control={inviteForm.control} label="Nama" name="name" required>
                {(field) => <Input {...field} />}
              </FormField>
              <FormField
                control={inviteForm.control}
                description="Wajib dipilih — tidak ada rumah sakit default."
                label="Rumah sakit"
                name="hospitalId"
                required
              >
                {(field) => (
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <SelectTrigger id="invite-hospital">
                      <SelectValue placeholder="Pilih rumah sakit" />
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
            <fieldset className="mt-4">
              <legend className="text-sm font-medium">Peran</legend>
              <p className="mt-1 text-sm text-muted-foreground">Admin Rumah Sakit ({SSO_INVITE_ROLE_KEY}) — terkunci.</p>
            </fieldset>
          </form>
        </Form>
      </ActionDialog>

      {/* Reset password / kirim ulang tautan aktivasi. */}
      <ActionDialog
        cancelLabel="Batal"
        description="Semua sesi lama dicabut dan tautan sebelumnya tidak berlaku. Tautan baru tampil sekali."
        onCancel={() => { setCopied(false); resetModal.close(); }}
        onOpenChange={(open) => { if (!open) { setCopied(false); resetModal.close(); } }}
        onSubmit={() => {
          if (resetTarget) void resetModal.run(resetTarget.id).catch(() => undefined);
        }}
        open={resetModal.open}
        phase={resetModal.phase}
        submitLabel="Buat tautan"
        success={
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Tautan reset untuk {resetTarget?.name ?? "pengguna"} — tampil sekali. Tutup modal untuk menghapusnya.
            </p>
            <code className="block break-all rounded-md bg-muted p-3 text-xs">{resetModal.result?.reset.link}</code>
            <Button
              disabled={!resetModal.result?.reset.link}
              onClick={() => {
                const link = resetModal.result?.reset.link;
                if (link) void navigator.clipboard.writeText(link).then(() => setCopied(true));
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {copied ? "Tersalin" : "Salin tautan"}
            </Button>
          </div>
        }
        title="Reset password"
      >
        {resetTarget ? (
          <p className="text-sm text-muted-foreground">Target: {resetTarget.name} · {resetTarget.email}</p>
        ) : null}
      </ActionDialog>

      {/* Ubah pengguna (pindah RS hanya ADMIN_SSO). */}
      <ActionDialog
        cancelLabel="Batal"
        description="Memindahkan RS mencabut semua sesi pengguna tersebut. Perubahan RS hanya tersedia untuk admin SSO."
        onCancel={() => { setEditingUser(null); editModal.close(); }}
        onOpenChange={(open) => { if (!open) { setEditingUser(null); editModal.close(); } }}
        onSubmit={() => {
          if (editingUser) void editModal.run(editingUser).catch(() => undefined);
        }}
        open={editModal.open}
        phase={editModal.phase}
        submitLabel="Simpan"
        title="Ubah pengguna"
      >
        {editingUser ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="edit-user-name">Nama</Label>
              <Input
                id="edit-user-name"
                onChange={(event) => setEditingUser({ ...editingUser, name: event.target.value })}
                value={editingUser.name}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-user-email">Email</Label>
              <Input
                id="edit-user-email"
                onChange={(event) => setEditingUser({ ...editingUser, email: event.target.value })}
                type="email"
                value={editingUser.email}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-user-status">Status</Label>
              <Select
                onValueChange={(value) => setEditingUser({ ...editingUser, status: value as "ACTIVE" | "DISABLED" })}
                value={editingUser.status}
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
                  onValueChange={(value) => setEditingUser({ ...editingUser, hospitalId: value })}
                  value={editingUser.hospitalId || undefined}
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
      </ActionDialog>

      {/* Tambah peran global. */}
      <ActionDialog
        cancelLabel="Batal"
        description="Peran baru tersedia di semua rumah sakit. Izin tidak dicentang = default deny."
        onCancel={() => { setNewRolePermissions([]); roleModal.close(); }}
        onOpenChange={(open) => { if (!open) { setNewRolePermissions([]); roleModal.close(); } }}
        onSubmit={roleForm.handleSubmit((values) => {
          void roleModal.run(values).catch(() => undefined);
        })}
        open={roleModal.open}
        phase={roleModal.phase}
        submitLabel="Tambah peran"
        title="Tambah peran"
      >
        <Form {...roleForm}>
          <form onSubmit={roleForm.handleSubmit((values) => {
            void roleModal.run(values).catch(() => undefined);
          })}>
            <FormSection columns={1} title="Data peran">
              <FormField control={roleForm.control} label="Kunci peran" name="key" required>
                {(field) => <Input {...field} placeholder="DOCTOR" />}
              </FormField>
              <FormField control={roleForm.control} label="Nama peran" name="name" required>
                {(field) => <Input {...field} placeholder="Dokter" />}
              </FormField>
              <FormField control={roleForm.control} label="Deskripsi" name="description">
                {(field) => <Input {...field} value={field.value ?? ""} />}
              </FormField>
            </FormSection>
            <div className="mt-4 space-y-2">
              <p className="text-sm font-medium">Izin awal</p>
              <ToggleList
                emptyLabel="Belum ada katalog izin."
                items={permissionItems}
                onToggle={(key) => setNewRolePermissions((current) =>
                  current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
                )}
                selected={newRolePermissions}
              />
            </div>
          </form>
        </Form>
      </ActionDialog>
    </PageContainer>
  );
}

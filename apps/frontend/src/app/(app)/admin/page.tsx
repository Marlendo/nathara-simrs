"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/admin/page.tsx
 * @description Pengguna & peran — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2/D4/D5/D6.
 *
 * Schema, role key, dan payload API TIDAK diubah. Autentikasi tetap SSO.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorState, LoadingState, StatusBadge, toast } from "@/components/shared/feedback";
import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createRole,
  createUser,
  getApiErrorMessage,
  listPermissions,
  listRoles,
  listUsers,
  setRolePermissions
} from "@/lib/simrs-api";
import type { Role, User } from "@/lib/types";

const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2),
  roleKeys: z.string().optional()
});

const createRoleSchema = z.object({
  key: z.string().min(2),
  name: z.string().min(2),
  description: z.string().optional()
});

const setPermissionSchema = z.object({
  roleId: z.string().min(1),
  permissionKeys: z.string().min(1)
});

type CreateUserFormValues = z.infer<typeof createUserSchema>;
type CreateRoleFormValues = z.infer<typeof createRoleSchema>;
type SetPermissionFormValues = z.infer<typeof setPermissionSchema>;

function splitCsv(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function AdminPage() {
  const qc = useQueryClient();

  const users = useQuery({ queryKey: ["admin", "users"], queryFn: listUsers });
  const roles = useQuery({ queryKey: ["admin", "roles"], queryFn: listRoles });
  const permissions = useQuery({ queryKey: ["admin", "permissions"], queryFn: listPermissions });

  const userForm = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { email: "", name: "", roleKeys: "staff" }
  });

  const roleForm = useForm<CreateRoleFormValues>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: { key: "", name: "", description: "" }
  });

  const rolePermForm = useForm<SetPermissionFormValues>({
    resolver: zodResolver(setPermissionSchema),
    defaultValues: { roleId: "", permissionKeys: "patients.read,patients.write" }
  });

  const createUserMutation = useMutation({
    mutationFn: (values: CreateUserFormValues) =>
      createUser({
        email: values.email,
        name: values.name,
        roleKeys: values.roleKeys ? splitCsv(values.roleKeys) : undefined
      }),
    onSuccess: async () => {
      toast.success("Pengguna berhasil ditambahkan");
      userForm.reset({ email: "", name: "", roleKeys: "staff" });
      await qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const createRoleMutation = useMutation({
    mutationFn: createRole,
    onSuccess: async () => {
      toast.success("Peran berhasil ditambahkan");
      roleForm.reset({ key: "", name: "", description: "" });
      await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const setRolePermMutation = useMutation({
    mutationFn: (values: SetPermissionFormValues) =>
      setRolePermissions(values.roleId, splitCsv(values.permissionKeys)),
    onSuccess: async () => {
      toast.success("Izin peran berhasil diperbarui");
      await qc.invalidateQueries({ queryKey: ["admin", "roles"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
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
              <Badge key={role.key} variant="outline">{role.key}</Badge>
            ))}
          </div>
        )
      },
      { id: "status", header: "Status", sortable: true, value: (row) => row.status, cell: (row) => <StatusBadge status={row.status} /> }
    ],
    []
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

  const adminError =
    users.isError || roles.isError || permissions.isError
      ? [users, roles, permissions].find((query) => query.isError)
      : undefined;

  return (
    <PageContainer>
      <PageHeader title="Pengguna & Peran" description="Kelola akun, peran, dan izin akses SIMRS." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tambah pengguna</CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...userForm}>
              <form onSubmit={userForm.handleSubmit((values) => createUserMutation.mutate(values))}>
                <FormSection title="Data akun" columns={1}>
                  <FormField control={userForm.control} name="email" label="Email" required>
                    {(field) => <Input {...field} type="email" />}
                  </FormField>
                  <FormField control={userForm.control} name="name" label="Nama" required>
                    {(field) => <Input {...field} />}
                  </FormField>
                  <FormField control={userForm.control} name="roleKeys" label="Kunci peran (dipisah koma)">
                    {(field) => <Input {...field} value={field.value ?? ""} placeholder="staff, nurse" />}
                  </FormField>
                </FormSection>
                <div className="mt-6">
                  <FormActions>
                    <Button disabled={createUserMutation.isPending} type="submit">
                      {createUserMutation.isPending ? "Menyimpan…" : "Tambah pengguna"}
                    </Button>
                  </FormActions>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tambah peran</CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...roleForm}>
              <form onSubmit={roleForm.handleSubmit((values) => createRoleMutation.mutate(values))}>
                <FormSection title="Data peran" columns={1}>
                  <FormField control={roleForm.control} name="key" label="Kunci peran" required>
                    {(field) => <Input {...field} placeholder="nurse" />}
                  </FormField>
                  <FormField control={roleForm.control} name="name" label="Nama peran" required>
                    {(field) => <Input {...field} placeholder="Perawat" />}
                  </FormField>
                  <FormField control={roleForm.control} name="description" label="Deskripsi">
                    {(field) => <Input {...field} value={field.value ?? ""} />}
                  </FormField>
                </FormSection>
                <div className="mt-6">
                  <FormActions>
                    <Button disabled={createRoleMutation.isPending} type="submit">
                      {createRoleMutation.isPending ? "Menyimpan…" : "Tambah peran"}
                    </Button>
                  </FormActions>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Berikan izin peran</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...rolePermForm}>
            <form onSubmit={rolePermForm.handleSubmit((values) => setRolePermMutation.mutate(values))}>
              <FormSection title="Izin akses" columns={3}>
                <FormField control={rolePermForm.control} name="roleId" label="Peran" required>
                  {(field) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger id="roleId">
                        <SelectValue placeholder="Pilih peran" />
                      </SelectTrigger>
                      <SelectContent>
                        {(roles.data ?? []).map((role) => (
                          <SelectItem key={role.id} value={role.id}>{role.key}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
                <FormField control={rolePermForm.control} name="permissionKeys" label="Kunci izin (dipisah koma)" required>
                  {(field) => <Input id="permissionKeys" {...field} />}
                </FormField>
                <div className="flex items-end">
                  <Button disabled={setRolePermMutation.isPending} type="submit">
                    {setRolePermMutation.isPending ? "Menyimpan…" : "Terapkan"}
                  </Button>
                </div>
              </FormSection>
            </form>
          </Form>
        </CardContent>
      </Card>

      {users.isLoading || roles.isLoading || permissions.isLoading ? (
        <LoadingState label="Memuat data administrasi…" />
      ) : null}
      {adminError ? (
        <ErrorState
          message={getApiErrorMessage(adminError.error)}
          onRetry={() => {
            void users.refetch();
            void roles.refetch();
            void permissions.refetch();
          }}
        />
      ) : null}

      {users.data && roles.data && permissions.data ? (
        <div className="grid gap-4 lg:grid-cols-2">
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

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Katalog izin</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {(permissions.data ?? []).map((permission) => (
                  <Badge key={permission.id} variant="outline">{permission.key}</Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </PageContainer>
  );
}

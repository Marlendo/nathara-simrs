import { PageContainer, PageHeader } from "@/components/shared/page";


/**
 * @file page.tsx
 * @path apps/frontend-vite/src/routes/dashboard-departments.tsx
 * @description Admin RS: kelola departemen/poli.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2, Plus, Users } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "@/components/shared/feedback";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle
} from "@/components/ui/sheet";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import {
  createDepartment,
  listDepartments,
  updateDepartment,
  type Department
} from "@/lib/hospital-admin-api";
import { Link } from "@/lib/navigation";
import { getApiErrorMessage } from "@/lib/simrs-api";

const deptSchema = z.object({
  name: z.string().min(2, "Nama minimal 2 karakter"),
  code: z.string().min(2, "Kode minimal 2 karakter").max(12, "Kode maksimal 12 karakter"),
  description: z.string().optional()
});

type DeptFormValues = z.infer<typeof deptSchema>;

export default function DepartmentsPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);

  const deptsQuery = useQuery({
    queryKey: ["departments"],
    queryFn: listDepartments
  });

  const form = useForm<DeptFormValues>({
    resolver: zodResolver(deptSchema),
    defaultValues: { name: "", code: "", description: "" }
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({ name: "", code: "", description: "" });
    setDialogOpen(true);
  };

  const openEdit = (dept: Department) => {
    setEditing(dept);
    form.reset({
      name: dept.name,
      code: dept.code,
      description: dept.description ?? ""
    });
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: DeptFormValues) =>
      editing
        ? updateDepartment(editing.id, {
            name: values.name,
            description: values.description
          })
        : createDepartment(values),
    onSuccess: () => {
      toast.success(editing ? "Departemen diperbarui" : "Departemen ditambahkan");
      setDialogOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["departments"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  if (deptsQuery.isLoading) {
    return (
      <PageContainer>
        <LoadingState label="Memuat departemen..." />
      </PageContainer>
    );
  }
  if (deptsQuery.isError) {
    return (
      <PageContainer>
        <ErrorState message={getApiErrorMessage(deptsQuery.error)} />
      </PageContainer>
    );
  }

  const list = deptsQuery.data ?? [];

  return (
    <PageContainer>
      <PageHeader
        action={<Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" />Tambah departemen</Button>}
        description="Kelola unit dan poli di rumah sakit."
        title="Departemen"
      />

      {list.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Belum ada departemen. Tambahkan departemen pertama.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {list.map((dept) => {
            const memberCount = (dept._count?.doctors ?? 0) + (dept._count?.users ?? 0);
            return (
              <Card key={dept.id} className="transition-colors hover:bg-muted/40">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      className="flex min-w-0 items-center gap-2 hover:underline"
                      href={`/dashboard/departments/${dept.id}`}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base">{dept.name}</CardTitle>
                        <CardDescription>Kode: {dept.code}</CardDescription>
                      </div>
                    </Link>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(dept)}>
                      Edit
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  {dept.description ? <p>{dept.description}</p> : null}
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-4 w-4" />
                      {memberCount} anggota
                    </span>
                    <Link
                      className="text-xs font-medium text-primary hover:underline"
                      href={`/dashboard/departments/${dept.id}`}
                    >
                      Lihat anggota
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Sheet open={dialogOpen} onOpenChange={setDialogOpen}>
        <SheetContent className="overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{editing ? "Ubah departemen" : "Tambah Departemen"}</SheetTitle>
          </SheetHeader>
          <Form {...form}>
            <form
              className="space-y-4"
              onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            >
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nama</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Kode</FormLabel>
                    <FormControl>
                      <Input {...field} disabled={Boolean(editing)} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Deskripsi (opsional)</FormLabel>
                    <FormControl>
                      <Textarea rows={2} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <SheetFooter className="pt-4">
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Simpan
                </Button>
              </SheetFooter>
            </form>
          </Form>
        </SheetContent>
      </Sheet>
    </PageContainer>
  );
}

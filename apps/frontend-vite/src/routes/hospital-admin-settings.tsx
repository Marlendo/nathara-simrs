import { PageHeader } from "@/components/shared/page";


/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/settings/page.tsx
 * @description Admin RS: pengaturan institusi.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Info, Loader2, Save, Shield } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "@/components/shared/feedback";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { displayName } from "@/lib/display-name";
import { getMyProfile, ROLE_LABELS, updateMyProfile } from "@/lib/profile-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

const profileSchema = z.object({
  name: z.string().min(2, "Nama minimal 2 karakter"),
  email: z.string().email("Email tidak valid")
});

// [migrasi SSO] form ganti password DIHAPUS — kredensial dikelola via SSO IdP, bukan API ini.

type ProfileFormValues = z.infer<typeof profileSchema>;

export default function HospitalAdminProfilePage() {
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile
  });

  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: "", email: "" }
  });

  useEffect(() => {
    if (!profileQuery.data) return;
    profileForm.reset({
      // SA-SIMRS-0017: fallback rapi + email sintetis internal jangan dipajang.
      name: displayName(profileQuery.data),
      email: profileQuery.data.hasUsableEmail === false ? "" : profileQuery.data.email
    });
  }, [profileQuery.data, profileForm]);

  const saveProfileMutation = useMutation({
    mutationFn: (values: ProfileFormValues) =>
      updateMyProfile({ name: values.name, email: values.email }),
    onSuccess: () => {
      toast.success("Profil berhasil disimpan");
      void queryClient.invalidateQueries({ queryKey: ["my-profile"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  if (profileQuery.isLoading) return <LoadingState label="Memuat profil Anda..." />;
  if (profileQuery.isError || !profileQuery.data) {
    return <ErrorState message={getApiErrorMessage(profileQuery.error)} />;
  }

  const profile = profileQuery.data;
  // Role bisa belum ada pada respons profil — jangan baca index/array method dari undefined.
  const profileRoles = Array.isArray(profile.roles) ? profile.roles : [];
  const primaryRole = profileRoles[0];

  return (
    <div className="space-y-6">
      <PageHeader
        description="Kelola data pribadi akun Anda sebagai Admin Rumah Sakit. Pengaturan sistem dan profil institusi dikelola oleh Admin Sistem."
        title="Profil Saya"
      />

      <Card className="bg-info/10">
        <CardContent className="flex gap-3 p-4 text-sm text-info">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>Admin Rumah Sakit</strong> adalah peran pada akun pengguna (bukan akun sistem).
            Anda mengelola operasional RS; konfigurasi platform tetap di menu Admin Sistem.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informasi Akun</CardTitle>
          <CardDescription>Data penugasan dan status login Anda (read-only).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Peran</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {profileRoles.map((role) => (
                <Badge key={role} variant="outline">
                  {ROLE_LABELS[role] ?? role}
                </Badge>
              ))}
            </div>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Status</p>
            <Badge className="mt-1" variant={profile.status === "ACTIVE" ? "success" : "danger"}>
              {profile.status === "ACTIVE" ? "Aktif" : "Nonaktif"}
            </Badge>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Rumah Sakit</p>
            <p className="mt-1 font-medium">{profile.hospital?.name ?? "—"}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm">
            <p className="text-muted-foreground">Departemen</p>
            <p className="mt-1 font-medium">{profile.department?.name ?? "—"}</p>
          </div>
          <div className="rounded-card bg-muted/50 p-3 text-sm sm:col-span-2">
            <p className="text-muted-foreground">Login terakhir</p>
            <p className="mt-1 font-medium">
              {profile.lastLoginAt
                ? format(new Date(profile.lastLoginAt), "dd MMM yyyy, HH:mm", { locale: idLocale })
                : "—"}
            </p>
          </div>
          {profile.mfaEnabled && (
            <div className="flex items-center gap-2 rounded-card bg-success/10 p-3 text-sm text-success sm:col-span-2">
              <Shield className="h-4 w-4" />
              MFA (autentikasi dua faktor) aktif pada akun ini
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Data Pribadi</CardTitle>
          <CardDescription>
            Nama dan email untuk identitas login Anda
            {primaryRole ? ` sebagai ${ROLE_LABELS[primaryRole] ?? primaryRole}` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...profileForm}>
            <form
              className="grid max-w-xl gap-4"
              onSubmit={profileForm.handleSubmit((values) => saveProfileMutation.mutate(values))}
            >
              <FormField
                control={profileForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nama Lengkap</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={profileForm.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email Login</FormLabel>
                    <FormControl>
                      <Input type="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div>
                <Button type="submit" disabled={saveProfileMutation.isPending}>
                  {saveProfileMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Simpan Profil
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Keamanan Akun</CardTitle>
          <CardDescription>Kredensial login dikelola via SSO IdP — hubungi admin bila perlu reset akses.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Akun ini masuk via SSO Supabase Production (satu-satunya jalan masuk). Ganti password lokal dinonaktifkan.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

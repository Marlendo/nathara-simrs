/**
 * @file account-token.tsx
 * @path apps/frontend-vite/src/routes/account-token.tsx
 * @description [F4] Halaman publik aktivasi/reset password akun internal.
 *   Token dibaca dari query string SEKALI, dikirim ke `/v1/auth/internal/activate`,
 *   TIDAK disimpan di localStorage/sessionStorage dan TIDAK dicetak ke console.
 * @see plan/sa_simrs_0020_f1_contract.md §6.1 (F4 activate)
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { PageContainer, PageHeader } from "@/components/shared";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { activateInternalAccount, getApiErrorMessage } from "@/lib/simrs-api";

const schema = z
  .object({
    newPassword: z.string().min(12, "Minimal 12 karakter").max(128),
    confirmPassword: z.string().min(1, "Ulangi password")
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Password tidak sama"
  });

type FormValues = z.infer<typeof schema>;

function tokenFromQuery(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

function TokenForm({ title, description }: { title: string; description: string }) {
  const [token] = useState(tokenFromQuery);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { newPassword: "", confirmPassword: "" }
  });

  const onSubmit = async (values: FormValues) => {
    setError(null);
    if (!token) {
      setError("Tautan tidak valid — minta tautan baru dari admin SIMRS.");
      return;
    }
    try {
      await activateInternalAccount(token, values.newPassword);
      setDone(true);
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  if (done) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Password berhasil ditetapkan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Silakan masuk dengan email dan password baru Anda.</p>
          <Button asChild>
            <a href="/login">Ke halaman masuk</a>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm text-muted-foreground">{description}</p>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <FormSection title="Password baru" columns={1}>
              <FormField control={form.control} name="newPassword" label="Password baru" required>
                {(field) => <Input {...field} type="password" autoComplete="new-password" />}
              </FormField>
              <FormField control={form.control} name="confirmPassword" label="Ulangi password" required>
                {(field) => <Input {...field} type="password" autoComplete="new-password" />}
              </FormField>
            </FormSection>
            {error ? <ErrorState message={error} /> : null}
            {form.formState.isSubmitting ? <LoadingState label="Menyimpan password…" /> : null}
            <div className="mt-6">
              <FormActions>
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? "Menyimpan…" : "Simpan password"}
                </Button>
              </FormActions>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}

export function ActivatePage() {
  return (
    <PageContainer>
      <PageHeader title="Aktivasi akun SIMRS" description="Tetapkan password awal akun internal Anda." />
      <TokenForm
        title="Aktivasi akun"
        description="Tautan aktivasi berlaku 24 jam dan hanya bisa dipakai sekali. Password minimal 12 karakter dengan huruf besar/kecil, angka, dan simbol."
      />
    </PageContainer>
  );
}

export function ResetPasswordPage() {
  return (
    <PageContainer>
      <PageHeader title="Reset password SIMRS" description="Tetapkan ulang password akun internal Anda." />
      <TokenForm
        title="Password baru"
        description="Tautan reset berlaku 24 jam dan hanya bisa dipakai sekali. Semua sesi lama telah dicabut."
      />
    </PageContainer>
  );
}

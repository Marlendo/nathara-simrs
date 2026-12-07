"use client";

/**
 * @file patient-form.tsx
 * @path apps/frontend/src/components/patients/patient-form.tsx
 * @description Form create/edit data pasien — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D6.
 *
 * Schema, props, dan payload TIDAK diubah.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

export const patientFormSchema = z.object({
  mrn: z.string().min(3, "MRN minimal 3 karakter"),
  name: z.string().min(2, "Nama minimal 2 karakter"),
  phone: z.string().optional(),
  address: z.string().optional(),
  birthDate: z.string().optional()
});

export type PatientFormValues = z.infer<typeof patientFormSchema>;

export function PatientForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitLabel,
  pending
}: {
  defaultValues: PatientFormValues;
  onSubmit: (values: PatientFormValues) => void;
  onCancel: () => void;
  submitLabel: string;
  pending?: boolean;
}) {
  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues
  });

  return (
    <Form {...form}>
      <form className="space-y-6" onSubmit={form.handleSubmit(onSubmit)}>
        <FormSection title="Identitas pasien" description="Data dasar yang dipakai di seluruh pelayanan." columns={2}>
          <FormField control={form.control} name="mrn" label="No. rekam medis" required>
            {(field) => <Input id="mrn" {...field} placeholder="MRN0002" />}
          </FormField>
          <FormField control={form.control} name="name" label="Nama pasien" required>
            {(field) => <Input id="name" {...field} placeholder="Nama pasien" />}
          </FormField>
          <FormField control={form.control} name="phone" label="Telepon">
            {(field) => <Input id="phone" {...field} value={field.value ?? ""} placeholder="08xxxxxxxxxx" />}
          </FormField>
          <FormField control={form.control} name="birthDate" label="Tanggal lahir">
            {(field) => <Input id="birthDate" {...field} value={field.value ?? ""} type="date" />}
          </FormField>
          <div className="md:col-span-2">
            <FormField control={form.control} name="address" label="Alamat">
              {(field) => <Input id="address" {...field} value={field.value ?? ""} placeholder="Alamat" />}
            </FormField>
          </div>
        </FormSection>
        <FormActions>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Batal
          </Button>
          <Button disabled={pending} type="submit">
            {pending ? "Menyimpan…" : submitLabel}
          </Button>
        </FormActions>
      </form>
    </Form>
  );
}

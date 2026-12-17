/**
 * @file patient-form.tsx
 * @path apps/frontend/src/components/patients/patient-form.tsx
 * @description [Batch 2 / A] Form create/edit pasien Nathara SIMRS: identitas lengkap
 *   (NIK, JK, goldar, alergi, kontak darurat, penjamin, HP/alamat/TL).
 *   NIK & gender WAJIB saat create; pada edit NIK boleh kosong (data lama).
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const BLOOD_TYPES = ["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG"] as const;
export const NO_GUARANTOR = "__none__";

function buildSchema(requireNik: boolean) {
  return z.object({
    mrn: z.string().min(3, "MRN minimal 3 karakter"),
    name: z.string().min(2, "Nama minimal 2 karakter"),
    nik: requireNik
      ? z.string().regex(/^\d{16}$/, "NIK wajib 16 digit angka")
      : z.string(),
    gender: z.enum(["MALE", "FEMALE", "OTHER"], { message: "Jenis kelamin wajib dipilih" }),
    birthDate: z.string().optional(),
    bloodType: z.union([z.enum(BLOOD_TYPES), z.literal("")]).optional(),
    /** Dipisah koma di UI; route mengubahnya menjadi string[] sebelum POST/PUT. */
    allergies: z.string().optional(),
    emergencyContact: z.string().max(120, "Kontak darurat maksimal 120 karakter").optional(),
    phone: z.string().max(30, "Telepon maksimal 30 karakter").optional(),
    address: z.string().max(255, "Alamat maksimal 255 karakter").optional(),
    guarantorId: z.string().optional(),
    /** Hanya untuk ADMIN_SSO — principal internal ditolak 403 oleh BE. */
    hospitalId: z.string().optional()
  });
}

export const patientFormSchema = buildSchema(true);
export const patientEditFormSchema = buildSchema(false);
export type PatientFormValues = z.infer<typeof patientFormSchema>;

export type PatientFormOption = { id: string; code: string; name: string };

export function PatientForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitLabel,
  pending,
  editing = false,
  showHospitalField = false,
  hospitals = [],
  guarantors = []
}: {
  defaultValues: PatientFormValues;
  onSubmit: (values: PatientFormValues) => void;
  onCancel: () => void;
  submitLabel: string;
  pending?: boolean;
  editing?: boolean;
  showHospitalField?: boolean;
  hospitals?: PatientFormOption[];
  guarantors?: PatientFormOption[];
}) {
  const form = useForm<PatientFormValues>({
    resolver: zodResolver(editing ? patientEditFormSchema : patientFormSchema),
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
          <FormField
            control={form.control}
            name="nik"
            label="NIK"
            required={!editing}
            description={editing ? "Kosongkan bila data lama belum memiliki NIK." : "16 digit angka, unik per RS."}
          >
            {(field) => <Input id="nik" {...field} value={field.value ?? ""} inputMode="numeric" placeholder="16 digit NIK" />}
          </FormField>
          <FormField control={form.control} name="gender" label="Jenis kelamin" required>
            {(field) => (
              <Select value={field.value ?? ""} onValueChange={field.onChange}>
                <SelectTrigger id="gender">
                  <SelectValue placeholder="Pilih jenis kelamin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MALE">Laki-laki</SelectItem>
                  <SelectItem value="FEMALE">Perempuan</SelectItem>
                  <SelectItem value="OTHER">Lainnya</SelectItem>
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField control={form.control} name="birthDate" label="Tanggal lahir">
            {(field) => <Input id="birthDate" {...field} value={field.value ?? ""} type="date" />}
          </FormField>
          <FormField control={form.control} name="bloodType" label="Golongan darah">
            {(field) => (
              <Select value={field.value ?? ""} onValueChange={field.onChange}>
                <SelectTrigger id="bloodType">
                  <SelectValue placeholder="Pilih golongan darah" />
                </SelectTrigger>
                <SelectContent>
                  {BLOOD_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type.replace("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField control={form.control} name="phone" label="Telepon">
            {(field) => <Input id="phone" {...field} value={field.value ?? ""} placeholder="08xxxxxxxxxx" />}
          </FormField>
          <FormField control={form.control} name="emergencyContact" label="Kontak darurat">
            {(field) => <Input id="emergencyContact" {...field} value={field.value ?? ""} placeholder="Nama/telepon kontak darurat" />}
          </FormField>
          <div className="md:col-span-2">
            <FormField control={form.control} name="address" label="Alamat">
              {(field) => <Input id="address" {...field} value={field.value ?? ""} placeholder="Alamat" />}
            </FormField>
          </div>
          <div className="md:col-span-2">
            <FormField
              control={form.control}
              name="allergies"
              label="Alergi"
              description="Pisahkan dengan koma. Maksimal 20 item, tiap item 100 karakter."
            >
              {(field) => (
                <Textarea id="allergies" {...field} value={field.value ?? ""} placeholder="Contoh: penisilin, udang" rows={2} />
              )}
            </FormField>
          </div>
        </FormSection>

        <FormSection title="Penjamin & unit" description="Penjamin default pasien; RS hanya dapat dipilih ADMIN_SSO." columns={2}>
          <FormField control={form.control} name="guarantorId" label="Penjamin">
            {(field) => (
              <Select value={field.value ?? ""} onValueChange={field.onChange}>
                <SelectTrigger id="guarantorId">
                  <SelectValue placeholder="Tanpa penjamin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GUARANTOR}>— Tanpa penjamin —</SelectItem>
                  {guarantors.map((guarantor) => (
                    <SelectItem key={guarantor.id} value={guarantor.id}>
                      {guarantor.code} · {guarantor.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          {showHospitalField ? (
            <FormField control={form.control} name="hospitalId" label="Rumah sakit" required>
              {(field) => (
                <Select value={field.value ?? ""} onValueChange={field.onChange}>
                  <SelectTrigger id="hospitalId">
                    <SelectValue placeholder="Pilih RS" />
                  </SelectTrigger>
                  <SelectContent>
                    {hospitals.map((hospital) => (
                      <SelectItem key={hospital.id} value={hospital.id}>
                        {hospital.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          ) : null}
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

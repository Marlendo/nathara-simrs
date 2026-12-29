/**
 * @file patient-form.tsx
 * @path apps/frontend-vite/src/components/patients/patient-form.tsx
 * @description Form create/edit pasien Nathara SIMRS (UAT 28 Des 2026):
 *   MRN otomatis, NIK 16 digit, gender MALE/FEMALE (legacy OTHER grandfather),
 *   DOB ≤ hari ini Jakarta, telepon digit 1–13, penjamin institusi/orang/tanpa.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormActions, FormField, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { jakartaDateToday } from "@/lib/waktu-jakarta";

const BLOOD_TYPES = ["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG"] as const;
export const NO_GUARANTOR = "__none__";

const PHONE_RULE = /^\d{1,13}$/;
const PHONE_MESSAGE = "Telepon hanya boleh angka, maksimal 13 digit";
const optionalPhone = z
  .union([z.literal(""), z.string().regex(PHONE_RULE, PHONE_MESSAGE)])
  .optional();

function buildSchema(requireNik: boolean, allowLegacyOther: boolean) {
  return z.object({
    mrn: z.string().optional(),
    name: z.string().min(2, "Nama minimal 2 karakter"),
    nik: requireNik
      ? z.string().regex(/^\d{16}$/, "NIK wajib 16 digit angka")
      : z.union([z.literal(""), z.string().regex(/^\d{16}$/, "NIK wajib 16 digit angka")]),
    gender: z.enum(allowLegacyOther ? ["MALE", "FEMALE", "OTHER"] : ["MALE", "FEMALE"], {
      message: "Jenis kelamin wajib dipilih"
    }),
    birthDate: z
      .string()
      .optional()
      .refine((value) => !value || value <= jakartaDateToday(), "Tanggal lahir tidak boleh melebihi hari ini"),
    bloodType: z.union([z.enum(BLOOD_TYPES), z.literal("")]).optional(),
    /** Dipisah koma di UI; route mengubahnya menjadi string[] sebelum POST/PUT. */
    allergies: z.string().optional(),
    emergencyContact: z.string().max(120, "Kontak darurat maksimal 120 karakter").optional(),
    phone: optionalPhone,
    address: z.string().max(255, "Alamat maksimal 255 karakter").optional(),
    guarantorMode: z.enum(["INSTITUTION", "PERSON", "NONE"]),
    guarantorId: z.string().optional(),
    guarantorPersonName: z.string().max(120, "Nama penjamin maksimal 120 karakter").optional(),
    guarantorPersonPhone: optionalPhone,
    guarantorPersonAddress: z.string().max(255, "Alamat penjamin maksimal 255 karakter").optional(),
    /** Hanya untuk ADMIN_SSO — principal internal ditolak 403 oleh BE. */
    hospitalId: z.string().optional()
  });
}

export const patientFormSchema = buildSchema(true, false);
export const patientEditFormSchema = buildSchema(false, true);
/** `""` = placeholder wajib pada form create; OTHER hanya untuk legacy grandfather. */
export type PatientFormValues = Omit<z.infer<typeof patientEditFormSchema>, "gender"> & {
  gender: "MALE" | "FEMALE" | "OTHER" | "";
};
export type GuarantorMode = PatientFormValues["guarantorMode"];

export type PatientFormOption = { id: string; code: string; name: string };

export function inferGuarantorMode(values: {
  guarantorId?: string | null;
  guarantorPersonName?: string | null;
}): GuarantorMode {
  if (values.guarantorId) return "INSTITUTION";
  if (values.guarantorPersonName) return "PERSON";
  return "NONE";
}

export function PatientForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitLabel,
  pending,
  editing = false,
  mrnAuto = false,
  legacyOther = false,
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
  mrnAuto?: boolean;
  legacyOther?: boolean;
  showHospitalField?: boolean;
  hospitals?: PatientFormOption[];
  guarantors?: PatientFormOption[];
}) {
  const form = useForm<PatientFormValues>({
    resolver: zodResolver(editing ? patientEditFormSchema : patientFormSchema) as any,
    defaultValues
  });
  const guarantorMode = form.watch("guarantorMode");

  const switchMode = (mode: GuarantorMode) => {
    form.setValue("guarantorMode", mode);
    if (mode !== "INSTITUTION") form.setValue("guarantorId", "");
    if (mode !== "PERSON") {
      form.setValue("guarantorPersonName", "");
      form.setValue("guarantorPersonPhone", "");
      form.setValue("guarantorPersonAddress", "");
    }
  };

  return (
    <Form {...form}>
      <form className="space-y-6" onSubmit={form.handleSubmit(onSubmit)}>
        <FormSection title="Identitas pasien" description="Data dasar yang dipakai di seluruh pelayanan." columns={2}>
          {mrnAuto ? (
            <div className="space-y-1.5">
              <Label>No. rekam medis</Label>
              <p className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                No. RM dibuat otomatis saat disimpan.
              </p>
            </div>
          ) : (
            <FormField control={form.control} name="mrn" label="No. rekam medis" required>
              {(field) => <Input id="mrn" {...field} value={field.value ?? ""} placeholder="MRN000001" />}
            </FormField>
          )}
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
                  {legacyOther ? <SelectItem disabled value="OTHER">Lainnya (data lama)</SelectItem> : null}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField control={form.control} name="birthDate" label="Tanggal lahir">
            {(field) => <Input id="birthDate" {...field} value={field.value ?? ""} max={jakartaDateToday()} type="date" />}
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
          <FormField
            control={form.control}
            name="phone"
            label="Telepon"
            description="Opsional; bila diisi hanya angka, maksimal 13 digit."
          >
            {(field) => (
              <Input id="phone" {...field} value={field.value ?? ""} inputMode="numeric" placeholder="08xxxxxxxxxx" />
            )}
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

        <FormSection title="Penjamin & unit" description="Pilih satu mode penjamin: institusi, orang lain, atau tanpa penjamin." columns={2}>
          <div className="space-y-2 md:col-span-2">
            <Label>Mode penjamin</Label>
            <div className="flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["INSTITUTION", "Penjamin institusi"],
                  ["PERSON", "Orang lain"],
                  ["NONE", "Tanpa penjamin"]
                ] as const
              ).map(([mode, label]) => (
                <label key={mode} className="flex items-center gap-2">
                  <input
                    checked={guarantorMode === mode}
                    name="guarantorMode"
                    onChange={() => switchMode(mode)}
                    type="radio"
                    value={mode}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {guarantorMode === "INSTITUTION" ? (
            <FormField control={form.control} name="guarantorId" label="Penjamin institusi" required>
              {(field) => (
                <Select value={field.value || NO_GUARANTOR} onValueChange={field.onChange}>
                  <SelectTrigger id="guarantorId">
                    <SelectValue placeholder="Pilih penjamin institusi" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_GUARANTOR}>— Pilih penjamin —</SelectItem>
                    {guarantors.map((guarantor) => (
                      <SelectItem key={guarantor.id} value={guarantor.id}>
                        {guarantor.code} · {guarantor.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          ) : null}

          {guarantorMode === "PERSON" ? (
            <>
              <FormField control={form.control} name="guarantorPersonName" label="Nama penjamin" required>
                {(field) => <Input id="guarantorPersonName" {...field} value={field.value ?? ""} placeholder="Nama penjamin" />}
              </FormField>
              <FormField
                control={form.control}
                name="guarantorPersonPhone"
                label="Telepon penjamin"
                description="Opsional; hanya angka, maksimal 13 digit."
              >
                {(field) => (
                  <Input
                    id="guarantorPersonPhone"
                    {...field}
                    value={field.value ?? ""}
                    inputMode="numeric"
                    placeholder="08xxxxxxxxxx"
                  />
                )}
              </FormField>
              <div className="md:col-span-2">
                <FormField control={form.control} name="guarantorPersonAddress" label="Alamat penjamin">
                  {(field) => <Input id="guarantorPersonAddress" {...field} value={field.value ?? ""} placeholder="Alamat penjamin" />}
                </FormField>
              </div>
            </>
          ) : null}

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

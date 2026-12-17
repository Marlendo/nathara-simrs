/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/patients/new/page.tsx
 * @description [Batch 2 / A] Tambah pasien — NIK + gender wajib, field PHI lengkap.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/lib/navigation";

import { PageContainer, PageHeader } from "@/components/shared";
import { toast } from "@/components/shared/feedback";
import { NO_GUARANTOR, PatientForm } from "@/components/patients/patient-form";
import { Card, CardContent } from "@/components/ui/card";
import { listGuarantors } from "@/lib/guarantors-api";
import { getMyProfile } from "@/lib/profile-api";
import { createPatient, getApiErrorMessage, listHospitals, type PatientPayload } from "@/lib/simrs-api";

export default function NewPatientPage() {
  const router = useRouter();
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const guarantors = useQuery({ queryKey: ["guarantors"], queryFn: listGuarantors });
  const isAdminSso = profile.data?.ssoPrincipal === "ADMIN_SSO";
  const hospitals = useQuery({ queryKey: ["hospitals"], queryFn: listHospitals, enabled: isAdminSso });

  const create = useMutation({
    mutationFn: createPatient,
    onSuccess: () => {
      toast.success("Pasien berhasil ditambahkan");
      router.replace("/patients");
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["patients"] });
    }
  });

  return (
    <PageContainer>
      <PageHeader title="Tambah Pasien" description="Buat rekam pasien baru dengan identitas lengkap." />

      <Card>
        <CardContent className="pt-6">
          <PatientForm
            defaultValues={{
              mrn: "",
              name: "",
              nik: "",
              gender: "OTHER",
              birthDate: "",
              bloodType: "",
              allergies: "",
              emergencyContact: "",
              phone: "",
              address: "",
              guarantorId: "",
              hospitalId: ""
            }}
            guarantors={guarantors.data ?? []}
            hospitals={hospitals.data ?? []}
            showHospitalField={isAdminSso}
            onSubmit={(values) =>
              create.mutate({
                mrn: values.mrn,
                name: values.name,
                nik: values.nik,
                gender: values.gender,
                ...(values.birthDate ? { birthDate: values.birthDate } : {}),
                ...(values.bloodType
                  ? { bloodType: values.bloodType as NonNullable<PatientPayload["bloodType"]> }
                  : {}),
                allergies: (values.allergies ?? "")
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
                  .slice(0, 20),
                ...(values.emergencyContact ? { emergencyContact: values.emergencyContact } : {}),
                ...(values.phone ? { phone: values.phone } : {}),
                ...(values.address ? { address: values.address } : {}),
                ...(values.guarantorId && values.guarantorId !== NO_GUARANTOR
                  ? { guarantorId: values.guarantorId }
                  : {}),
                ...(isAdminSso && values.hospitalId ? { hospitalId: values.hospitalId } : {})
              })
            }
            onCancel={() => router.back()}
            submitLabel="Simpan pasien"
            pending={create.isPending}
          />
        </CardContent>
      </Card>
    </PageContainer>
  );
}

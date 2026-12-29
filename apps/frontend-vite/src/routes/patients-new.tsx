/**
 * @file page.tsx
 * @path apps/frontend-vite/src/routes/patients-new.tsx
 * @description [Batch 2 / A + UAT 28] Tambah pasien — MRN auto, NIK + gender wajib,
 *   DOB ≤ hari ini, telepon digit ≤13, penjamin eksklusif. Mendukung `returnTo=queues`.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "@/lib/navigation";

import { PageContainer, PageHeader } from "@/components/shared";
import { toast } from "@/components/shared/feedback";
import { NO_GUARANTOR, PatientForm } from "@/components/patients/patient-form";
import { Card, CardContent } from "@/components/ui/card";
import { listGuarantors } from "@/lib/guarantors-api";
import { getMyProfile } from "@/lib/profile-api";
import { createPatient, getApiErrorMessage, listHospitals, type PatientPayload } from "@/lib/simrs-api";

export default function NewPatientPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get("returnTo");
  const qc = useQueryClient();

  const profile = useQuery({ queryKey: ["profile"], queryFn: getMyProfile });
  const guarantors = useQuery({ queryKey: ["guarantors"], queryFn: listGuarantors });
  const isAdminSso = profile.data?.ssoPrincipal === "ADMIN_SSO";
  const hospitals = useQuery({ queryKey: ["hospitals"], queryFn: listHospitals, enabled: isAdminSso });

  const create = useMutation({
    mutationFn: createPatient,
    onSuccess: (patient) => {
      toast.success(`Pasien berhasil ditambahkan — No. RM ${patient.mrn}`);
      if (returnTo === "queues") {
        router.replace("/queues", { patientId: patient.id });
      } else {
        router.replace("/patients");
      }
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
            mrnAuto
            defaultValues={{
              name: "",
              nik: "",
              gender: "",
              birthDate: "",
              bloodType: "",
              allergies: "",
              emergencyContact: "",
              phone: "",
              address: "",
              guarantorMode: "NONE",
              guarantorId: "",
              guarantorPersonName: "",
              guarantorPersonPhone: "",
              guarantorPersonAddress: "",
              hospitalId: ""
            }}
            guarantors={guarantors.data ?? []}
            hospitals={hospitals.data ?? []}
            showHospitalField={isAdminSso}
            onSubmit={(values) =>
              create.mutate({
                name: values.name,
                nik: values.nik,
                gender: values.gender as "MALE" | "FEMALE",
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
                ...(values.guarantorMode === "INSTITUTION" &&
                values.guarantorId &&
                values.guarantorId !== NO_GUARANTOR
                  ? { guarantorId: values.guarantorId }
                  : {}),
                ...(values.guarantorMode === "PERSON"
                  ? {
                      ...(values.guarantorPersonName ? { guarantorPersonName: values.guarantorPersonName } : {}),
                      ...(values.guarantorPersonPhone ? { guarantorPersonPhone: values.guarantorPersonPhone } : {}),
                      ...(values.guarantorPersonAddress ? { guarantorPersonAddress: values.guarantorPersonAddress } : {})
                    }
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

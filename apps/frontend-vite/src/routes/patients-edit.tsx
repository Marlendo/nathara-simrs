/**
 * @file page.tsx
 * @path apps/frontend-vite/src/routes/patients-edit.tsx
 * @description [Batch 2 / A + UAT 28] Ubah pasien — detail penuh via `patients.read`
 *   + audit, payload partial; `hospitalId` tidak pernah dikirim (ditolak BE).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "@/lib/navigation";

import { PageContainer, PageHeader } from "@/components/shared";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import {
  inferGuarantorMode,
  NO_GUARANTOR,
  PatientForm
} from "@/components/patients/patient-form";
import { Card, CardContent } from "@/components/ui/card";
import { listGuarantors } from "@/lib/guarantors-api";
import { getApiErrorMessage, getPatient, updatePatient, type PatientPayload } from "@/lib/simrs-api";

export default function EditPatientPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const patient = useQuery({ queryKey: ["patient", id], queryFn: () => getPatient(id) });
  const guarantors = useQuery({ queryKey: ["guarantors"], queryFn: listGuarantors });

  const save = useMutation({
    mutationFn: (values: Partial<PatientPayload>) => updatePatient(id, values),
    onSuccess: () => {
      toast.success("Data pasien berhasil diperbarui");
      router.replace("/patients");
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: ["patients"] });
      await qc.invalidateQueries({ queryKey: ["patient", id] });
    }
  });

  return (
    <PageContainer>
      <PageHeader title="Ubah Pasien" description="Perbarui data pasien." />

      <Card>
        <CardContent className="space-y-4 pt-6">
          {patient.isLoading ? <LoadingState label="Memuat data pasien…" /> : null}
          {patient.isError ? (
            <ErrorState message={getApiErrorMessage(patient.error)} onRetry={() => { void patient.refetch(); }} />
          ) : null}

          {patient.data ? (
            <PatientForm
              editing
              legacyOther={patient.data.gender === "OTHER"}
              guarantors={guarantors.data ?? []}
              defaultValues={{
                mrn: patient.data.mrn,
                name: patient.data.name,
                nik: patient.data.nik ?? "",
                gender: patient.data.gender ?? "",
                birthDate: patient.data.birthDate ? patient.data.birthDate.slice(0, 10) : "",
                bloodType: patient.data.bloodType ?? "",
                allergies: (patient.data.allergies ?? []).join(", "),
                emergencyContact: patient.data.emergencyContact ?? "",
                phone: patient.data.phone ?? "",
                address: patient.data.address ?? "",
                guarantorMode: inferGuarantorMode(patient.data),
                guarantorId: patient.data.guarantorId ?? "",
                guarantorPersonName: patient.data.guarantorPersonName ?? "",
                guarantorPersonPhone: patient.data.guarantorPersonPhone ?? "",
                guarantorPersonAddress: patient.data.guarantorPersonAddress ?? "",
                hospitalId: ""
              }}
              onSubmit={(values) =>
                save.mutate({
                  mrn: values.mrn,
                  name: values.name,
                  ...(values.nik ? { nik: values.nik } : {}),
                  gender: values.gender as "MALE" | "FEMALE" | "OTHER",
                  ...(values.birthDate ? { birthDate: values.birthDate } : { birthDate: undefined }),
                  ...(values.bloodType
                    ? { bloodType: values.bloodType as NonNullable<PatientPayload["bloodType"]> }
                    : { bloodType: undefined }),
                  allergies: (values.allergies ?? "")
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean)
                    .slice(0, 20),
                  emergencyContact: values.emergencyContact,
                  phone: values.phone,
                  address: values.address,
                  // [D7] Kirim "" / nilai kosong agar mode lawan benar-benar dibersihkan BE.
                  guarantorId:
                    values.guarantorMode === "INSTITUTION" &&
                    values.guarantorId &&
                    values.guarantorId !== NO_GUARANTOR
                      ? values.guarantorId
                      : "",
                  guarantorPersonName: values.guarantorMode === "PERSON" ? values.guarantorPersonName : "",
                  guarantorPersonPhone: values.guarantorMode === "PERSON" ? values.guarantorPersonPhone : "",
                  guarantorPersonAddress: values.guarantorMode === "PERSON" ? values.guarantorPersonAddress : ""
                })
              }
              onCancel={() => router.back()}
              submitLabel="Simpan perubahan"
              pending={save.isPending}
            />
          ) : null}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

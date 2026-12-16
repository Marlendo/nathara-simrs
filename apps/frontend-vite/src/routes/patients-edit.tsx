/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/patients/[id]/edit/page.tsx
 * @description Ubah pasien — design system Nathara SIMRS (FASE 6).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "@/lib/navigation";

import { PageContainer, PageHeader } from "@/components/shared";
import { ErrorState, LoadingState, toast } from "@/components/shared/feedback";
import { PatientForm } from "@/components/patients/patient-form";
import { Card, CardContent } from "@/components/ui/card";
import { getApiErrorMessage, getPatient, updatePatient } from "@/lib/simrs-api";

export default function EditPatientPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const patient = useQuery({
    queryKey: ["patient", id],
    queryFn: () => getPatient(id)
  });

  const save = useMutation({
    mutationFn: (values: {
      mrn: string;
      name: string;
      phone?: string;
      address?: string;
      birthDate?: string;
    }) => updatePatient(id, values),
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
            <ErrorState
              message={getApiErrorMessage(patient.error)}
              onRetry={() => { void patient.refetch(); }}
            />
          ) : null}

          {patient.data ? (
            <PatientForm
              defaultValues={{
                mrn: patient.data.mrn,
                name: patient.data.name,
                phone: patient.data.phone ?? "",
                address: patient.data.address ?? "",
                birthDate: patient.data.birthDate ? patient.data.birthDate.slice(0, 10) : ""
              }}
              onSubmit={(values) => save.mutate(values)}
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

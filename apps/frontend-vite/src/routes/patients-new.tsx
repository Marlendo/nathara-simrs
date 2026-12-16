/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/patients/new/page.tsx
 * @description Tambah pasien — design system Nathara SIMRS (FASE 6).
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/lib/navigation";

import { PageContainer, PageHeader } from "@/components/shared";
import { toast } from "@/components/shared/feedback";
import { PatientForm } from "@/components/patients/patient-form";
import { Card, CardContent } from "@/components/ui/card";
import { createPatient, getApiErrorMessage } from "@/lib/simrs-api";

export default function NewPatientPage() {
  const router = useRouter();
  const qc = useQueryClient();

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
      <PageHeader title="Tambah Pasien" description="Buat rekam pasien baru." />

      <Card>
        <CardContent className="pt-6">
          <PatientForm
            defaultValues={{ mrn: "", name: "", phone: "", address: "", birthDate: "" }}
            onSubmit={(values) => create.mutate(values)}
            onCancel={() => router.back()}
            submitLabel="Simpan pasien"
            pending={create.isPending}
          />
        </CardContent>
      </Card>
    </PageContainer>
  );
}

"use client";

import { PageHeader } from "@/components/shared/page";


/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/doctor/history/page.tsx
 * @description Dokter: riwayat kunjungan.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { useQuery } from "@tanstack/react-query";
import { listVisits } from "@/lib/simrs-api";
import { LoadingState, ErrorState } from "@/components/shared/feedback";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function DoctorHistoryPage() {
  const visits = useQuery({ queryKey: ["visits"], queryFn: () => listVisits({ limit: 20 }) });

  if (visits.isLoading) return <LoadingState />;
  if (visits.isError) return <ErrorState message="Gagal memuat riwayat" />;

  const rows = visits.data?.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader description="Kunjungan terdokumentasi untuk pasien." title="Riwayat Pasien" />
      <div className="space-y-3">
        {rows.map((v) => (
          <Card key={v.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{v.patient?.name ?? "Pasien"}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {v.complaint ?? "—"} · {new Date(v.startedAt).toLocaleString("id-ID")}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

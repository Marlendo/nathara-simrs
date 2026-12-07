"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/visits/[id]/resume/page.tsx
 * @description [F6 / AC-2] Resume medis Nathara SIMRS per Visit: diagnosis,
 * tindakan, resep, dan hanya hasil APPROVED (Fase 4). Terbit saat RME FINAL.
 * Cookie sesi SSO httpOnly — NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 6 · plan/pm_simrs_0009_master_workflow.md tahap 10
 */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";

import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { getPathwayVisit, getApiErrorMessage } from "@/lib/f1-api";
import { getResume } from "@/lib/f6-api";

export default function F6ResumePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const visit = useQuery({ queryKey: ["f1-visit", id], queryFn: () => getPathwayVisit(id) });
  const resume = useQuery({ queryKey: ["f6-resume", id], queryFn: () => getResume(id) });

  if (visit.isLoading || resume.isLoading) return <LoadingState label="Memuat resume medis…" />;
  if (visit.isError) {
    return <ErrorState message={getApiErrorMessage(visit.error)} onRetry={() => visit.refetch()} />;
  }

  const patient = visit.data?.patient?.name ?? "-";
  const mrn = visit.data?.patient?.mrn ?? "-";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Resume medis — ${patient}`}
        description={`${mrn} · ${new Date(visit.data?.startedAt ?? Date.now()).toLocaleString("id-ID")}`}
        action={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline">
              <Link href={`/hospital-admin/visits/${id}`}>Detail kunjungan</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/hospital-admin/visits/${id}/closure`}>Penutupan</Link>
            </Button>
          </div>
        }
      />

      {resume.isError ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Resume belum terbit</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Resume diterbitkan otomatis ketika RME difinalkan — setelah tagihan lunas/tertanggung penjamin.
            </p>
            <p className="text-sm">{getApiErrorMessage(resume.error)}</p>
          </CardContent>
        </Card>
      ) : resume.data ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle className="text-base">Ringkasan per visit</CardTitle>
            <Badge variant="success">TERBIT</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Diterbitkan {new Date(resume.data.issuedAt).toLocaleString("id-ID")}
              {resume.data.actorSub ? ` · oleh ${resume.data.actorSub}` : ""}
            </p>
            <pre className="whitespace-pre-wrap rounded-md bg-muted p-4 text-sm leading-relaxed">
              {resume.data.summary}
            </pre>
            <p className="text-xs text-muted-foreground">
              Hasil penunjang yang dikutip hanya yang berstatus APPROVED (Fase 4).
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

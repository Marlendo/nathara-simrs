/**
 * @file dashboard-visit-resume.tsx
 * @path apps/frontend-vite/src/routes/dashboard-visit-resume.tsx
 * @description [SA-SIMRS-0033 / F6 / D5] Resume medis Nathara SIMRS per Visit:
 * diagnosis, tindakan, resep, dan hanya hasil APPROVED. Terbit saat RME FINAL;
 * dibaca lewat pintu internal `/visits/:id/resume` (visits.read).
 */

import { useQuery } from "@tanstack/react-query";

import { PageContainer, PageHeader } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { Link, useParams } from "@/lib/navigation";
import { getApiErrorMessage, getVisit, getVisitResume } from "@/lib/simrs-api";

export default function DashboardVisitResumePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const visit = useQuery({ queryKey: ["dashboard-visit", id], queryFn: () => getVisit(id) });
  const resume = useQuery({ queryKey: ["dashboard-visit-resume", id], queryFn: () => getVisitResume(id), retry: false });

  if (visit.isLoading || resume.isLoading) {
    return <PageContainer><LoadingState label="Memuat resume medis…" /></PageContainer>;
  }
  if (visit.isError) {
    return (
      <PageContainer>
        <ErrorState message={getApiErrorMessage(visit.error)} onRetry={() => visit.refetch()} />
      </PageContainer>
    );
  }

  const patient = visit.data?.patient?.name ?? "-";
  const mrn = visit.data?.patient?.mrn ?? "-";

  return (
    <PageContainer>
      <PageHeader
        title={`Resume medis — ${patient}`}
        description={`${mrn} · ${new Date(visit.data?.startedAt ?? Date.now()).toLocaleString("id-ID")}`}
        action={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline">
              <Link href={`/dashboard/visits/${id}`}>Detail kunjungan</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/dashboard/visits/${id}/closure`}>Penutupan</Link>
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
    </PageContainer>
  );
}

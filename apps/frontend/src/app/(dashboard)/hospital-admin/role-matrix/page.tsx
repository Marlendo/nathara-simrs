"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/role-matrix/page.tsx
 * @description [F7 / AC-3] Tampilan baca matriks peran klinis × route F1–F7.
 * Guard SSO kanonis tetap pintu depan; matriks = otorisasi di dalamnya.
 * Route tanpa baris = default-deny 403. Daftar peran final DITAHAN pemilik dokumen.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getApiErrorMessage, getClinicalMatrix } from "@/lib/f7-api";

export default function ClinicalRoleMatrixPage() {
  const query = useQuery({ queryKey: ["f7-matrix"], queryFn: getClinicalMatrix });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Matriks Peran Klinis"
        description="Peta kewenangan per route. Prinsipal dengan peran di luar baris ditolak 403; pasien tidak memiliki akses."
      />

      {query.isLoading ? <LoadingBlock label="Memuat matriks..." /> : null}
      {query.isError ? <ErrorBlock message={getApiErrorMessage(query.error)} onRetry={() => void query.refetch()} /> : null}
      {query.data ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4" /> Kebijakan
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="warning">{query.data.status}</Badge>
                <Badge variant="outline">{query.data.defaultPolicy}</Badge>
                <Badge variant="outline">{query.data.patientAccess}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{query.data.canonicalGuard}</p>
              <p className="text-xs text-muted-foreground">{query.data.note}</p>
              <p className="text-xs text-muted-foreground">{query.data.source} · {query.data.totalRows} baris</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Baris Matriks</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Fase</TableHead><TableHead>Route</TableHead><TableHead>Peran Diizinkan</TableHead><TableHead>Keterangan</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {(query.data.rows ?? []).map((row) => (
                    <TableRow key={row.key}>
                      <TableCell><Badge variant="outline">{row.phase}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{row.key}</TableCell>
                      <TableCell className="text-xs">{row.roles.join(", ")}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{row.note}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

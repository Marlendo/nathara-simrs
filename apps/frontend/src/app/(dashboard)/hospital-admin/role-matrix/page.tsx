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

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getApiErrorMessage, getClinicalMatrix, type MatrixRow } from "@/lib/f7-api";

export default function ClinicalRoleMatrixPage() {
  const query = useQuery({ queryKey: ["f7-matrix"], queryFn: getClinicalMatrix });

  const columns: DataTableColumn<MatrixRow>[] = [
    { id: "phase", header: "Fase", cell: (row) => <Badge variant="outline">{row.phase}</Badge> },
    { id: "key", header: "Route", sortable: true, cell: (row) => <span className="font-mono text-xs">{row.key}</span> },
    { id: "roles", header: "Peran diizinkan", value: (row) => row.roles.join(", "), cell: (row) => row.roles.join(", ") },
    { id: "note", header: "Keterangan", value: (row) => row.note }
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Matriks Peran Klinis"
        description="Peta kewenangan per route. Prinsipal dengan peran di luar baris ditolak 403; pasien tidak memiliki akses."
      />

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
              <DataTable
                columns={columns}
                data={query.data.rows ?? []}
                emptyMessage="Belum ada baris matriks peran."
                error={query.isError ? getApiErrorMessage(query.error) : null}
                getRowId={(row) => row.key}
                loading={query.isLoading}
                onRetry={() => { void query.refetch(); }}
              />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

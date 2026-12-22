/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/staff/results/validation/page.tsx
 * @description [F4 / AC-1..4] UI validasi hasil Lab + Radio: Input→Validasi→Tersedia.
 * - Tombol aksi menulis status VERIFIED/APPROVED lewat endpoint baru (bukan enum mati).
 * - Kolom "Divalidasi oleh" menampilkan aktor audit (identitas SSO).
 * - Panel "Tersedia" hanya menampilkan APPROVED — PENDING tidak bocor ke konsumen hilir.
 * Guard: cookie sesi SSO kanonis via /v1/results/* — NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 4
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/components/shared/feedback";

import { DataTable } from "@/components/shared/data-table";
import type { DataTableColumn } from "@/components/shared/data-table";
import { StatusBadge, statusLabel } from "@/components/shared/feedback";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getApiErrorMessage,
  listAvailableResults,
  listResultWorklist,
  verifyResult,
  type F4ResultKind,
  type F4ResultRow,
  type F4ResultStatus
} from "@/lib/f4-api";

const KINDS: { value: F4ResultKind; label: string }[] = [
  { value: "LABORATORY", label: "Laboratorium" },
  { value: "RADIOLOGY", label: "Radiologi" }
];

const STATUSES: F4ResultStatus[] = ["PENDING", "VERIFIED", "APPROVED"];

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("id-ID");
}

const selectClass = "h-9 rounded-control border border-input bg-background px-2 text-sm hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function ResultValidationPage() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<F4ResultKind | "">("");
  const [status, setStatus] = useState<F4ResultStatus | "">("");
  const [q, setQ] = useState("");

  const availableColumns: DataTableColumn<F4ResultRow>[] = [
    { id: "kind", header: "Jenis", value: (row) => row.kind, cell: (row) => row.kind === "LABORATORY" ? "Lab" : "Radio" },
    // [DEV-0043] Cross-link ke halaman detail kunjungan lama dihapus — halaman
    // dormant dihapus total (addendum PM 2026-12-22), tidak ada tujuan valid.
    { id: "patient", header: "Pasien", value: (row) => row.patientName },
    { id: "orderLabel", header: "Pemeriksaan" },
    { id: "detail", header: "Hasil", cell: (row) => row.detail ?? "—" },
    { id: "verifiedById", header: "Divalidasi oleh", value: (row) => row.verifiedById ?? "", cell: (row) => <span className="font-mono text-xs">{row.verifiedById ?? "—"}</span> },
    { id: "verifiedAt", header: "Waktu validasi", value: (row) => row.verifiedAt ?? "", cell: (row) => formatDate(row.verifiedAt) }
  ];

  const worklistColumns: DataTableColumn<F4ResultRow>[] = [
    { id: "kind", header: "Jenis", value: (row) => row.kind, cell: (row) => row.kind === "LABORATORY" ? "Lab" : "Radio" },
    // [DEV-0043] Cross-link ke halaman detail kunjungan lama dihapus — halaman
    // dormant dihapus total (addendum PM 2026-12-22), tidak ada tujuan valid.
    { id: "patient", header: "Pasien", value: (row) => row.patientName },
    { id: "orderLabel", header: "Pemeriksaan" },
    { id: "detail", header: "Hasil", cell: (row) => row.detail ?? "—" },
    { id: "status", header: "Status", sortable: true, value: (row) => row.status, cell: (row) => (
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={row.status} />
        {row.available ? <StatusBadge status="TERSEDIA" /> : null}
      </div>
    ) },
    { id: "verifiedById", header: "Divalidasi oleh", value: (row) => row.verifiedById ?? "", cell: (row) => (
      <span className="font-mono text-xs">
        {row.verifiedById ?? "—"}
        {row.verifiedAt ? <span className="block text-[10px]">{formatDate(row.verifiedAt)}</span> : null}
      </span>
    ) }
  ];

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["f4-results"] });
  };

  const worklist = useQuery({
    queryKey: ["f4-results", "worklist", kind, status, q],
    queryFn: () =>
      listResultWorklist({
        ...(kind ? { kind } : {}),
        ...(status ? { status } : {}),
        ...(q.trim() ? { q: q.trim() } : {}),
        limit: 100
      })
  });

  const available = useQuery({
    queryKey: ["f4-results", "available"],
    queryFn: () => listAvailableResults({ limit: 100 })
  });

  const verify = useMutation({
    mutationFn: (input: { row: F4ResultRow; to: Exclude<F4ResultStatus, "PENDING"> }) =>
      verifyResult(input.row.kind, input.row.id, input.to),
    onSuccess: async (result) => {
      toast.success(`Status hasil menjadi ${result.status}`);
      await refresh();
    },
    onError: (error) => toast.error(getApiErrorMessage(error))
  });

  const action = (row: F4ResultRow) => {
    if (row.status === "PENDING") {
      return (
        <Button
          size="sm"
          variant="outline"
          disabled={verify.isPending}
          onClick={() => verify.mutate({ row, to: "VERIFIED" })}
        >
          Verifikasi
        </Button>
      );
    }
    if (row.status === "VERIFIED") {
      return (
        <Button
          size="sm"
          disabled={verify.isPending}
          onClick={() => verify.mutate({ row, to: "APPROVED" })}
        >
          Setujui
        </Button>
      );
    }
    return <span className="text-xs text-muted-foreground">Tersedia</span>;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Validasi Hasil"
        description="Nathara SIMRS · rantai Input → Validasi → Hasil Tersedia untuk laboratorium dan radiologi. Hanya hasil APPROVED yang dikonsumsi RME, kasir, dan laporan."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Hasil tersedia (APPROVED)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Kontrak baca hilir: hasil PENDING/VERIFIED tidak termasuk di daftar ini.
          </p>
          <DataTable
            columns={availableColumns}
            data={available.data?.data ?? []}
            emptyMessage="Belum ada hasil yang disetujui."
            error={available.isError ? getApiErrorMessage(available.error) : null}
            getRowId={(row) => `${row.kind}-${row.id}`}
            loading={available.isLoading}
            onRetry={() => { void available.refetch(); }}
            searchable={false}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Worklist validasi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>Jenis</Label>
              <select
                className={selectClass}
                value={kind}
                onChange={(event) => setKind(event.target.value as F4ResultKind | "")}
              >
                <option value="">Semua</option>
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Status</Label>
              <select
                className={selectClass}
                value={status}
                onChange={(event) => setStatus(event.target.value as F4ResultStatus | "")}
              >
                <option value="">Semua</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-56 flex-1 space-y-1">
              <Label>Cari pasien / pemeriksaan</Label>
              <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Nama pasien, parameter..." />
            </div>
            <Button disabled={worklist.isFetching} onClick={() => worklist.refetch()} variant="secondary">
              Muat ulang
            </Button>
          </div>

          <DataTable
            columns={worklistColumns}
            data={worklist.data?.data ?? []}
            emptyMessage="Belum ada hasil pada filter ini."
            error={worklist.isError ? getApiErrorMessage(worklist.error) : null}
            getRowId={(row) => `${row.kind}-${row.id}`}
            loading={worklist.isLoading}
            onRetry={() => { void worklist.refetch(); }}
            rowActions={action}
            searchable={false}
          />
        </CardContent>
      </Card>
    </div>
  );
}

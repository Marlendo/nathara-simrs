"use client";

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
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

function statusVariant(status: F4ResultStatus): "warning" | "default" | "success" {
  if (status === "PENDING") return "warning";
  if (status === "VERIFIED") return "default";
  return "success";
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("id-ID");
}

const selectClass = "h-9 rounded-md border bg-background px-2 text-sm";

export default function ResultValidationPage() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<F4ResultKind | "">("");
  const [status, setStatus] = useState<F4ResultStatus | "">("");
  const [q, setQ] = useState("");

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
          {available.isLoading ? <LoadingBlock label="Memuat hasil tersedia..." /> : null}
          {available.isError ? (
            <ErrorBlock message={getApiErrorMessage(available.error)} onRetry={() => available.refetch()} />
          ) : null}
          {available.data?.data.length === 0 ? <EmptyBlock message="Belum ada hasil APPROVED" /> : null}
          {available.data && available.data.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Jenis</TableHead>
                  <TableHead>Pasien</TableHead>
                  <TableHead>Pemeriksaan</TableHead>
                  <TableHead>Hasil</TableHead>
                  <TableHead>Divalidasi oleh</TableHead>
                  <TableHead>Waktu validasi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(available.data.data ?? []).map((row) => (
                  <TableRow key={`${row.kind}-${row.id}`}>
                    <TableCell>{row.kind === "LABORATORY" ? "Lab" : "Radio"}</TableCell>
                    <TableCell>
                      <Link className="underline" href={`/hospital-admin/visits/${row.visitId}`}>
                        {row.patientName}
                      </Link>
                    </TableCell>
                    <TableCell>{row.orderLabel}</TableCell>
                    <TableCell>{row.detail ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{row.verifiedById ?? "—"}</TableCell>
                    <TableCell>{formatDate(row.verifiedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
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
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-56 flex-1 space-y-1">
              <Label>Cari pasien / pemeriksaan</Label>
              <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Nama pasien, parameter..." />
            </div>
            <Button variant="secondary" onClick={() => worklist.refetch()} disabled={worklist.isFetching}>
              Refresh
            </Button>
          </div>

          {worklist.isLoading ? <LoadingBlock label="Memuat worklist hasil..." /> : null}
          {worklist.isError ? (
            <ErrorBlock message={getApiErrorMessage(worklist.error)} onRetry={() => worklist.refetch()} />
          ) : null}
          {worklist.data?.data.length === 0 ? <EmptyBlock message="Belum ada hasil pada filter ini" /> : null}
          {worklist.data && worklist.data.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Jenis</TableHead>
                  <TableHead>Pasien</TableHead>
                  <TableHead>Pemeriksaan</TableHead>
                  <TableHead>Hasil</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Divalidasi oleh</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(worklist.data.data ?? []).map((row) => (
                  <TableRow key={`${row.kind}-${row.id}`}>
                    <TableCell>{row.kind === "LABORATORY" ? "Lab" : "Radio"}</TableCell>
                    <TableCell>
                      <Link className="underline" href={`/hospital-admin/visits/${row.visitId}`}>
                        {row.patientName}
                      </Link>
                    </TableCell>
                    <TableCell>{row.orderLabel}</TableCell>
                    <TableCell>{row.detail ?? "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                        {row.available ? <Badge variant="success">Tersedia</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {row.verifiedById ?? "—"}
                      {row.verifiedAt ? <span className="block text-[10px]">{formatDate(row.verifiedAt)}</span> : null}
                    </TableCell>
                    <TableCell className="text-right">{action(row)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * @file f4-api.ts
 * @path apps/frontend/src/lib/f4-api.ts
 * @description [F4] Klien API validasi hasil Lab + Radio (Input→Validasi→Tersedia).
 * Semua route memakai cookie sesi SSO httpOnly via `api` (withCredentials) —
 * NOL token lokal, NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 4
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type F4ResultStatus = "PENDING" | "VERIFIED" | "APPROVED";
export type F4ResultKind = "LABORATORY" | "RADIOLOGY";

export type F4ResultRow = {
  id: string;
  kind: F4ResultKind;
  status: F4ResultStatus;
  available: boolean;
  orderId: string;
  orderLabel: string;
  detail: string | null;
  visitId: string;
  patientName: string;
  mrn: string | null;
  resultedAt: string;
  verifiedAt: string | null;
  verifiedById: string | null;
};

export type F4StatusResult = Pick<
  F4ResultRow,
  "id" | "kind" | "status" | "available" | "verifiedAt" | "verifiedById"
>;

export type F4List = {
  data: F4ResultRow[];
  meta: { page: number; limit: number; total: number };
};

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

export { getApiErrorMessage };

/** Worklist operasional: menampilkan PENDING sebagai status kerja (bukan "tersedia"). */
export async function listResultWorklist(params?: {
  kind?: F4ResultKind;
  status?: F4ResultStatus;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<F4List> {
  const res = await api.get("/results/worklist", { params });
  return unwrap<F4List>(res.data);
}

/** [AC-3] Satu-satunya daftar "tersedia" untuk RME/kasir/laporan — HANYA APPROVED. */
export async function listAvailableResults(params?: {
  visitId?: string;
  kind?: F4ResultKind;
  page?: number;
  limit?: number;
}): Promise<F4List> {
  const res = await api.get("/results/available", { params });
  return unwrap<F4List>(res.data);
}

export async function verifyResult(
  kind: F4ResultKind,
  resultId: string,
  status: Exclude<F4ResultStatus, "PENDING">
): Promise<F4StatusResult> {
  const path = kind === "LABORATORY" ? "laboratory" : "radiology";
  const res = await api.patch(`/results/${path}/${resultId}/status`, { status });
  return unwrap<F4StatusResult>(res.data);
}

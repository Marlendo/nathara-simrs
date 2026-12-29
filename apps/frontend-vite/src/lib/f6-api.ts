/**
 * @file f6-api.ts
 * @path apps/frontend/src/lib/f6-api.ts
 * @description [F6] Klien API billing tunggal + resume medis Nathara SIMRS.
 * Semua request memakai `api` (withCredentials → cookie sesi SSO httpOnly).
 * NOL token lokal, NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 6
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type F6LegacyBillingStatus = {
  activePath: "BillingInvoice";
  archivedPaths: string[];
  writeBlocked: boolean;
  archivedRows: { billing: number; items: number; payments: number };
};

export { getApiErrorMessage };

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

// [SA-SIMRS-0033 §4] getResume (jalur SSO /medical-records/visit/:id/resume) DIHAPUS;
// pengganti internal: getVisitResume di simrs-api.ts → GET /visits/:id/resume.

/** [AC-1] Bukti terukur: satu jalur invoice aktif, jalur warisan dibekukan. */
export async function getLegacyBillingStatus(): Promise<F6LegacyBillingStatus> {
  const res = await api.get("/billing/legacy/status");
  return unwrap<F6LegacyBillingStatus>(res.data);
}

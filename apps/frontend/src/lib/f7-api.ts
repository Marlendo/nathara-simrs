/**
 * @file f7-api.ts
 * @path apps/frontend/src/lib/f7-api.ts
 * @description [F7] Klien API M9 penunjang "Lainnya" + dashboard Mutu + matriks peran.
 * Semua route memakai cookie sesi SSO httpOnly via `api` (withCredentials):
 * NOL token lokal, NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type F7ResultStatus = "PENDING" | "VERIFIED" | "APPROVED";

export type SupportCatalogRow = {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  hospitalId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SupportOrderRow = {
  id: string;
  clinicalOrderId: string | null;
  visitId: string;
  catalogId: string;
  status: F7ResultStatus;
  resultText: string | null;
  resultFileUrl: string | null;
  resultedAt: string | null;
  verifiedAt: string | null;
  verifiedBySub: string | null;
  clinicalOrder: {
    id: string;
    number: string;
    type: string;
    status: string;
    orderedAt: string;
    visit: {
      id: string;
      jalur: string;
      endedAt: string | null;
      patient: { id: string; mrn: string; name: string };
      doctor: { id: string; code: string; name: string };
    };
    doctor: { id: string; code: string; name: string };
  } | null;
  catalog: { id: string; code: string; name: string; category: string };
};

export type Paginated<T> = { data: T[]; meta: { page: number; limit: number; total: number } };

export type QualityDashboard = {
  framework: {
    groups: readonly string[];
    currentGroup: string;
    source: string;
    scope: string;
    dependencies: Record<string, string>;
    indicatorRule: string;
  };
  indicators: Array<{
    id: string;
    code: string;
    name: string;
    category: string | null;
    definition: string | null;
    source: string | null;
  }>;
  approvedCount: number;
  status: string;
  message: string;
  serviceSummary: {
    note: string;
    visits: number;
    visitsByJalur: Array<{ jalur: string; count: number }>;
    clinicalOrdersByType: Array<{ type: string; count: number }>;
    approvedSupportResults: number;
  };
  financialSummary: { note: string; invoices: number; total: number; paid: number };
  generatedAt: string;
};

export type MatrixRow = {
  key: string;
  phase: string;
  roles: readonly string[];
  note: string;
};

export type ClinicalMatrix = {
  status: string;
  canonicalGuard: string;
  ssoAdminPrincipal: string;
  patientAccess: string;
  defaultPolicy: string;
  source: string;
  note: string;
  totalRows: number;
  rows: MatrixRow[];
};

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

export { getApiErrorMessage };

export async function listSupportCatalog(params?: { category?: string; limit?: number }): Promise<Paginated<SupportCatalogRow>> {
  const res = await api.get("/support-exams/catalog", { params });
  return unwrap<Paginated<SupportCatalogRow>>(res.data);
}

export async function createSupportCatalog(input: {
  code: string;
  name: string;
  category: string;
  description?: string;
}): Promise<SupportCatalogRow> {
  const res = await api.post("/support-exams/catalog", input);
  return unwrap<SupportCatalogRow>(res.data);
}

export async function listSupportOrders(params?: {
  visitId?: string;
  category?: string;
  status?: F7ResultStatus;
  limit?: number;
}): Promise<Paginated<SupportOrderRow>> {
  const res = await api.get("/support-exams/orders", { params });
  return unwrap<Paginated<SupportOrderRow>>(res.data);
}

export async function createSupportOrder(input: {
  visitId: string;
  doctorId: string;
  catalogId: string;
  notes?: string;
}): Promise<SupportOrderRow> {
  const res = await api.post("/support-exams/orders", input);
  return unwrap<SupportOrderRow>(res.data);
}

export async function inputSupportResult(
  id: string,
  input: { resultText?: string; resultFileUrl?: string }
): Promise<SupportOrderRow> {
  const res = await api.post(`/support-exams/orders/${id}/result`, input);
  return unwrap<SupportOrderRow>(res.data);
}

export async function verifySupportResult(
  id: string,
  status: Exclude<F7ResultStatus, "PENDING">
): Promise<SupportOrderRow> {
  const res = await api.patch(`/support-exams/orders/${id}/result/status`, { status });
  return unwrap<SupportOrderRow>(res.data);
}

export async function getBillableItem(id: string): Promise<{
  invoiceItem: { name: string; qty: number; price: number };
  tariffStatus: string;
  note: string;
}> {
  const res = await api.get(`/support-exams/orders/${id}/billable`);
  return unwrap(res.data);
}

export async function getQualityDashboard(): Promise<QualityDashboard> {
  const res = await api.get("/quality/dashboard");
  return unwrap<QualityDashboard>(res.data);
}

export async function getClinicalMatrix(): Promise<ClinicalMatrix> {
  const res = await api.get("/clinical-access/matrix");
  return unwrap<ClinicalMatrix>(res.data);
}

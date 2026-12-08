/**
 * @file f3-api.ts
 * @path apps/frontend/src/lib/f3-api.ts
 * @description [F3] Klien API order bersama + konsultasi + tindakan (Nathara SIMRS).
 * Satu pintu `/orders` untuk Lab/Radio/Konsultasi/Tindakan. Cookie sesi SSO httpOnly
 * via `api` (withCredentials) — NOL token lokal, NOL login lokal.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 3
 */

import { api } from "@/lib/api";
import type { VisitJalur } from "@/lib/f1-api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type F3OrderType = "LABORATORY" | "RADIOLOGY" | "CONSULTATION" | "MEDICAL_ACTION";
export type F3OrderStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type F3ConsultationStatus = "REQUESTED" | "RESPONDED";

export type F3DoctorRef = { id: string; code: string; name: string; specialty?: string | null };

export type F3Order = {
  id: string;
  number: string;
  type: F3OrderType;
  status: F3OrderStatus;
  notes: string | null;
  orderedAt: string;
  visitId: string;
  doctorId: string;
  visit: {
    id: string;
    jalur: VisitJalur;
    startedAt: string;
    endedAt: string | null;
    patient: { id: string; mrn: string; name: string };
    doctor: F3DoctorRef;
    guarantor: { id: string; code: string; name: string } | null;
  };
  doctor: F3DoctorRef;
  laboratoryOrder: { id: string; testType: string; status: string; results: unknown[] } | null;
  radiologyOrder: { id: string; examType: string; status: string; results: unknown[] } | null;
  consultation: {
    id: string;
    status: F3ConsultationStatus;
    specialistId: string | null;
    specialist: F3DoctorRef | null;
    requestNotes: string | null;
    response: string | null;
    requestedAt: string;
    respondedAt: string | null;
  } | null;
  medicalActionExecution: {
    id: string;
    actionId: string;
    action: { id: string; code: string; name: string };
    doctor: F3DoctorRef;
    performedAt: string;
    notes: string | null;
  } | null;
};

export type F3CatalogItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  hospitalId: string;
  isActive: boolean;
};

export type F3ListResult = { data: F3Order[]; meta: { page: number; limit: number; total: number } };

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

export { getApiErrorMessage };

export async function listClinicalOrders(params?: {
  visitId?: string;
  type?: F3OrderType;
  jalur?: VisitJalur;
  page?: number;
  limit?: number;
  q?: string;
}): Promise<F3ListResult> {
  const res = await api.get("/orders", { params });
  const body = res.data as { data?: F3Order[]; meta?: F3ListResult["meta"] };
  return { data: body.data ?? [], meta: body.meta ?? { page: 1, limit: 0, total: 0 } };
}

export async function createClinicalOrder(input: {
  type: F3OrderType;
  visitId: string;
  doctorId: string;
  notes?: string;
  testType?: string;
  examType?: string;
  specialistId?: string;
  requestNotes?: string;
  actionId?: string;
  executorId?: string;
}): Promise<F3Order> {
  const res = await api.post("/orders", input);
  return unwrap<F3Order>(res.data);
}

export async function setClinicalOrderStatus(id: string, status: F3OrderStatus): Promise<F3Order> {
  const res = await api.patch(`/orders/${id}/status`, { status });
  return unwrap<F3Order>(res.data);
}

export async function respondConsultation(
  id: string,
  input: { response: string; specialistId?: string }
): Promise<F3Order> {
  const res = await api.post(`/orders/${id}/consultation/response`, input);
  return unwrap<F3Order>(res.data);
}

export async function listMedicalActions(): Promise<F3CatalogItem[]> {
  const res = await api.get("/orders/medical-actions");
  return unwrap<F3CatalogItem[]>(res.data) ?? [];
}

export async function createMedicalAction(input: {
  code: string;
  name: string;
  description?: string;
}): Promise<F3CatalogItem> {
  const res = await api.post("/orders/medical-actions", input);
  return unwrap<F3CatalogItem>(res.data);
}

export async function setMedicalActionActive(id: string, isActive: boolean): Promise<F3CatalogItem> {
  const res = await api.patch(`/orders/medical-actions/${id}`, { isActive });
  return unwrap<F3CatalogItem>(res.data);
}

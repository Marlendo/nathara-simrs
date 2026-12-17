/**
 * @file patients-api.ts
 * @path apps/frontend/src/lib/patients-api.ts
 * @description API client khusus modul pasien.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { api } from "./api";
import type { ApiEnvelope, Paginated, Patient } from "./types";

/** [Batch 2 / A] NIK + gender wajib saat create; lihat `simrs-api.ts#PatientPayload`. */
type PatientPayload = {
  mrn: string;
  name: string;
  nik: string;
  gender: "MALE" | "FEMALE" | "OTHER";
  birthDate?: string;
  bloodType?: "A_POS" | "A_NEG" | "B_POS" | "B_NEG" | "AB_POS" | "AB_NEG" | "O_POS" | "O_NEG";
  allergies?: string[];
  emergencyContact?: string;
  phone?: string;
  address?: string;
  guarantorId?: string;
  hospitalId?: string;
};

export async function listPatients(params: { page?: number; limit?: number; q?: string; nik?: string; phone?: string }) {
  const res = await api.get<ApiEnvelope<Patient[]>>("/patients", { params });
  const body: any = res.data;
  if (body?.success === false) throw new Error(body.error?.message ?? "Request failed");
  // our backend returns {success:true,data,meta}
  return { data: body.data as Patient[], meta: body.meta } as Paginated<Patient>;
}

export async function getPatient(id: string) {
  const res = await api.get<ApiEnvelope<Patient>>(`/patients/${id}`);
  const body: any = res.data;
  if (body?.success === false) throw new Error(body.error?.message ?? "Request failed");
  return (body.data ?? body) as Patient;
}

export async function createPatient(input: PatientPayload) {
  const res = await api.post<ApiEnvelope<Patient>>("/patients", input);
  const body: any = res.data;
  if (body?.success === false) throw new Error(body.error?.message ?? "Request failed");
  return (body.data ?? body) as Patient;
}

export async function updatePatient(id: string, input: Partial<PatientPayload>) {
  const res = await api.put<ApiEnvelope<Patient>>(`/patients/${id}`, input);
  const body: any = res.data;
  if (body?.success === false) throw new Error(body.error?.message ?? "Request failed");
  return (body.data ?? body) as Patient;
}

export async function deletePatient(id: string) {
  const res = await api.delete<ApiEnvelope<{ id: string }>>(`/patients/${id}`);
  const body: any = res.data;
  if (body?.success === false) throw new Error(body.error?.message ?? "Request failed");
  return body.data ?? body;
}


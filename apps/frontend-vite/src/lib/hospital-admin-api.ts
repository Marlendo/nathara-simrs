/**
 * @file hospital-admin-api.ts
 * @path apps/frontend/src/lib/hospital-admin-api.ts
 * @description API client modul admin rumah sakit. [SA-SIMRS-0028 / koreksi human]
 *   departments DIPERTAHANKAN; klien staff internal dipindah ke
 *   `lib/internal-staff-api.ts` (pintu internal + CSRF).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { api } from "./api";
import type { DashboardStat } from "@/components/dashboard-overview";

type ApiEnvelope<T> = { success?: boolean; data?: T };

function unwrap<T>(payload: ApiEnvelope<T> | T): T {
  if (payload && typeof payload === "object" && "data" in payload && payload.data !== undefined) {
    return payload.data as T;
  }
  return payload as T;
}

export type HospitalOverview = {
  stats: DashboardStat[];
  hospitalName: string;
  generatedAt: string;
};

export type HospitalProfile = {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string | null;
  status: string;
};

export type Department = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  hospitalId: string;
  /** [SA-SIMRS-0035] Hitungan anggota = dokter + staf (pasien tidak dihitung). */
  _count?: { doctors: number; users: number };
};

export type DepartmentMember = {
  id: string;
  name: string;
  type: "doctor" | "staff";
  code?: string;
  roleKeys?: string[];
  departmentId: string | null;
};

export type DepartmentCandidate = DepartmentMember & {
  currentDepartmentCode: string | null;
  needsMove: boolean;
};

export type DepartmentMembersResponse = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  hospitalId: string;
  _count: { doctors: number; users: number };
  doctors: DepartmentMember[];
  staff: DepartmentMember[];
};

export type DailyReport = {
  date: string;
  hospitalId: string;
  summary: {
    visits: number;
    appointments: number;
    queueCompleted: number;
    revenue: number;
    revenueFormatted: string;
  };
  visitsByStatus: Array<{ status: string; count: number }>;
  topDiagnoses: Array<{ diagnosis: string; count: number }>;
  /** [F2 / AC-4] Pendapatan harian per penjamin (parsial; analitik penuh = Fase 8). */
  revenueByGuarantor: Array<{
    guarantorId: string | null;
    code: string | null;
    name: string;
    count: number;
    total: number;
    totalFormatted: string;
  }>;
  generatedAt: string;
};

export async function getHospitalOverview(): Promise<HospitalOverview> {
  const response = await api.get<ApiEnvelope<HospitalOverview>>("/health/hospital-overview");
  return unwrap(response.data);
}

export async function getHospitalDefault(): Promise<HospitalProfile> {
  const response = await api.get<ApiEnvelope<HospitalProfile>>("/hospitals/default");
  return unwrap(response.data);
}

/** [Batch 2] Daftar RS lengkap untuk halaman manajemen RS (system-admin). */
export async function listHospitalProfiles(): Promise<HospitalProfile[]> {
  const response = await api.get<ApiEnvelope<HospitalProfile[]>>("/hospitals");
  return unwrap(response.data);
}

export type HospitalWriteInput = {
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  logoUrl?: string;
  status?: string;
};

/** [Batch 2] POST /v1/hospitals — hanya admin SSO (hospitals.write). */
export async function createHospital(input: HospitalWriteInput): Promise<HospitalProfile> {
  const response = await api.post<ApiEnvelope<HospitalProfile>>("/hospitals", input);
  return unwrap(response.data);
}

export async function updateHospital(
  id: string,
  input: Partial<Pick<HospitalProfile, "name" | "address" | "phone" | "email" | "logoUrl" | "status">>
): Promise<HospitalProfile> {
  const response = await api.patch<ApiEnvelope<HospitalProfile>>(`/hospitals/${id}`, input);
  return unwrap(response.data);
}

export async function listDepartments(): Promise<Department[]> {
  const response = await api.get<ApiEnvelope<Department[]>>("/departments");
  return unwrap(response.data);
}

export async function createDepartment(input: {
  name: string;
  code: string;
  description?: string;
}): Promise<Department> {
  const response = await api.post<ApiEnvelope<Department>>("/departments", input);
  return unwrap(response.data);
}

export async function updateDepartment(
  id: string,
  input: { name?: string; description?: string }
): Promise<Department> {
  const response = await api.patch<ApiEnvelope<Department>>(`/departments/${id}`, input);
  return unwrap(response.data);
}

/** [SA-SIMRS-0035] Anggota departemen (dokter + staf tenant-scoped, tanpa email/PHI). */
export async function getDepartmentMembers(id: string): Promise<DepartmentMembersResponse> {
  const response = await api.get<ApiEnvelope<DepartmentMembersResponse>>(`/departments/${id}/members`);
  return unwrap(response.data);
}

export type DepartmentCandidatesResponse = {
  data: DepartmentCandidate[];
  meta: { page: number; limit: number; total: number };
};

/** [DEV-SIMRS-0068] ResponseInterceptor membungkus { data, meta } dalam { success, data } — unwrap seperti endpoint lain. */
export async function getDepartmentCandidates(
  id: string,
  params: { type: "doctor" | "staff"; q?: string; page?: number; limit?: number }
): Promise<DepartmentCandidatesResponse> {
  const response = await api.get<ApiEnvelope<DepartmentCandidatesResponse>>(
    `/departments/${id}/members/candidates`,
    { params }
  );
  return unwrap(response.data);
}

export async function addDepartmentMember(
  id: string,
  type: "doctor" | "staff",
  memberId: string
): Promise<{ id: string; type: "doctor" | "staff"; departmentId: string }> {
  const response = await api.put(`/departments/${id}/members/${type}/${memberId}`);
  return unwrap(response.data);
}

export async function removeDepartmentMember(
  id: string,
  type: "doctor" | "staff",
  memberId: string
): Promise<{ id: string; type: "doctor" | "staff"; departmentId: string | null }> {
  const response = await api.delete(`/departments/${id}/members/${type}/${memberId}`);
  return unwrap(response.data);
}

export async function getDailyReport(date?: string): Promise<DailyReport> {
  const response = await api.get<ApiEnvelope<DailyReport>>("/reports/daily", {
    params: date ? { date } : undefined
  });
  return unwrap(response.data);
}

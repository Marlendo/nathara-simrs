/**
 * @file hospital-admin-api.ts
 * @path apps/frontend/src/lib/hospital-admin-api.ts
 * @description API client modul admin rumah sakit.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { api } from "./api";
import { internalMutationHeaders } from "./internal-auth-api";
import type { DashboardStat } from "@/components/dashboard-overview";
import type { AuthTokenOnce, ResetPasswordResult } from "./types";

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
};

export type AssignableRole = { key: string; name: string };

export type StaffUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  hospitalId?: string | null;
  departmentId?: string | null;
  roles: Array<{ id: string; key: string; name: string }>;
  createdAt: string;
  // [Batch 2 / A / A-T13] `/users` hanya mengembalikan id + mrn; PHI via detail pasien.
  patientProfile?: {
    id: string;
    mrn: string;
  } | null;
};

/**
 * [SA-SIMRS-0023 / P0] Allow-list pintu internal — TANPA patientProfile/MRN,
 * hospitalId, passwordHash, supabaseSub, atau token. Backend yang menentukan
 * tenant dari cookie, FE tidak pernah mengirim hospitalId.
 */
export type InternalStaffUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  departmentId: string | null;
  roles: Array<{ id: string; key: string; name: string }>;
  credentialStatus: "PENDING" | "SET" | "SSO";
  createdAt: string;
  updatedAt: string;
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

/**
 * [SA-SIMRS-0023 / P0] Endpoint internal, BUKAN `/users` (SSO-only).
 * Halaman `/hospital-admin/staff` internal-only → tidak perlu cabang pintu.
 */
export async function listHospitalStaff(params?: {
  page?: number;
  limit?: number;
  q?: string;
}): Promise<InternalStaffUser[]> {
  const response = await api.get<ApiEnvelope<InternalStaffUser[]>>("/auth/internal/staff", { params });
  return unwrap(response.data);
}

export async function listAssignableStaffRoles(): Promise<AssignableRole[]> {
  const response = await api.get<ApiEnvelope<AssignableRole[]>>("/auth/internal/staff/assignable-roles");
  return unwrap(response.data);
}

/**
 * [SA-SIMRS-0024 / P1] Ketersediaan peran RS milik sesi. FE TIDAK mengirim
 * hospitalId — tenant ditentukan BE dari cookie pintu internal.
 */
export type HospitalRoleItem = {
  /** Role.id GLOBAL — dipakai sebagai `roleId` pada PUT. */
  id: string;
  key: string;
  name: string;
  enabled: boolean;
  assignable: boolean;
  pinned: boolean;
  assignedCount: number;
};

export async function listHospitalRoles(): Promise<HospitalRoleItem[]> {
  const response = await api.get<ApiEnvelope<HospitalRoleItem[]>>("/auth/internal/hospital-roles");
  return unwrap(response.data);
}

/** Toggle ketersediaan satu peran di RS sesi (filter komposit di BE). */
export async function setHospitalRoleEnabled(
  roleId: string,
  enabled: boolean
): Promise<{ ok: true; enabled: boolean }> {
  const response = await api.put<ApiEnvelope<{ ok: true; enabled: boolean }>>(
    `/auth/internal/hospital-roles/${encodeURIComponent(roleId)}`,
    { enabled },
    { headers: internalMutationHeaders() }
  );
  return unwrap(response.data);
}

/** [Batch 2 / C2-a] POST /users juga mengembalikan token aktivasi sekali tampil. */
export type CreateHospitalStaffResult = StaffUser & { activation: AuthTokenOnce };

export async function createHospitalStaff(input: {
  email: string;
  name: string;
  roleKeys: string[];
  departmentId?: string;
}): Promise<CreateHospitalStaffResult> {
  const response = await api.post<ApiEnvelope<CreateHospitalStaffResult>>("/users", input);
  return unwrap(response.data);
}

/**
 * [Batch 2 / C2-b] Pintu internal HOSPITAL_ADMIN: minta tautan reset staf
 * RS sendiri. Izin `users.write` + tenant dicek server dari sesi cookie.
 */
export async function forgotHospitalStaffPassword(userId: string): Promise<ResetPasswordResult> {
  const response = await api.post<ApiEnvelope<ResetPasswordResult>>("/auth/internal/password/forgot", { userId });
  return unwrap(response.data);
}

export async function updateHospitalStaff(
  id: string,
  input: {
    email?: string;
    name?: string;
    status?: "ACTIVE" | "DISABLED";
    roleKeys?: string[];
    departmentId?: string | null;
  }
): Promise<StaffUser> {
  const response = await api.put<ApiEnvelope<StaffUser>>(`/users/${id}`, input);
  return unwrap(response.data);
}

export async function updateHospitalPatientAccount(
  userId: string,
  patientId: string,
  input: {
    name: string;
    email: string;
    status?: "ACTIVE" | "DISABLED";
    mrn: string;
    phone?: string;
    address?: string;
    birthDate?: string;
  }
): Promise<void> {
  await updateHospitalStaff(userId, {
    name: input.name,
    email: input.email,
    status: input.status
  });
  const response = await api.put<ApiEnvelope<unknown>>(`/patients/${patientId}`, {
    name: input.name,
    mrn: input.mrn,
    phone: input.phone,
    address: input.address,
    birthDate: input.birthDate || undefined
  });
  unwrap(response.data);
}

export async function getDailyReport(date?: string): Promise<DailyReport> {
  const response = await api.get<ApiEnvelope<DailyReport>>("/reports/daily", {
    params: date ? { date } : undefined
  });
  return unwrap(response.data);
}

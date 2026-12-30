/**
 * @file simrs-api.ts
 * @path apps/frontend/src/lib/simrs-api.ts
 * @description API client terpusat: wrapper endpoint SIMRS dengan unwrap envelope.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import axios from "axios";

import { api } from "@/lib/api";
import { RATE_LIMIT_MESSAGE } from "@/lib/query-retry";
import type {
  ApiEnvelope,
  Appointment,
  AppointmentStatus,
  AuthUser,
  BillingInvoice,
  DailyOrderSummary,
  Doctor,
  FileObject,
  HospitalRef,
  InviteUserResult,
  LaboratoryOrder,
  MedicalRecord,
  Medicine,
  Paginated,
  Patient,
  Permission,
  QueueEntry,
  QueueStatus,
  RadiologyOrder,
  ResetPasswordResult,
  Role,
  User,
  Visit,
  VisitClosure,
  VisitClosureState,
  VisitClosureType,
  VisitDetail,
  VisitJalur,
  VisitResume
} from "@/lib/types";

export type { VisitClosure, VisitClosureState, VisitClosureType, VisitDetail, VisitJalur, VisitResume } from "@/lib/types";

function unwrap<T>(payload: ApiEnvelope<T> | T): T {
  if (
    payload &&
    typeof payload === "object" &&
    "success" in payload &&
    payload.success === false
  ) {
    throw new Error(payload.error?.message ?? "Request failed");
  }

  if (payload && typeof payload === "object" && "success" in payload && payload.success === true) {
    return payload.data;
  }

  return payload as T;
}

function unwrapPaginated<T>(payload: ApiEnvelope<T[]> | { data: T[]; meta?: Paginated<T>["meta"] }) {
  const body = payload as ApiEnvelope<T[]>;
  const data = unwrap<T[]>(body);
  const meta =
    payload &&
    typeof payload === "object" &&
    "meta" in payload &&
    payload.meta &&
    typeof payload.meta === "object"
      ? (payload.meta as Paginated<T>["meta"])
      : { page: 1, limit: data.length, total: data.length };

  return { data, meta } as Paginated<T>;
}

export function getApiErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      const baseUrl = api.defaults.baseURL ?? import.meta.env.VITE_API_URL ?? "API URL tidak diketahui";
      return `Tidak bisa terhubung ke server API (${baseUrl}). Pastikan backend aktif dan VITE_API_URL benar.`;
    }

    // [bug 2026-12-08] 429 harus jujur, bukan pesan throttle mentah/generik.
    if (error.response.status === 429) return RATE_LIMIT_MESSAGE;

    const message =
      (error.response?.data as { error?: { message?: string } })?.error?.message ??
      error.response?.statusText ??
      error.message;
    return message;
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error";
}

// [migrasi SSO K7] Login password lokal DIMATIKAN — SATU pintu /auth/sso/login via Supabase access_token.
export async function loginStaff(): Promise<never> { throw new Error("Login password dimatikan — gunakan SSO"); }
export async function loginPatient(): Promise<never> { throw new Error("Login pasien dimatikan — gunakan SSO"); }
export async function login(): Promise<never> { throw new Error("Login password dimatikan — gunakan SSO"); }
export async function ssoLogin(accessToken: string) {
  const response = await api.post("/auth/sso/login", {}, { headers: { Authorization: `Bearer ${accessToken}` } });
  return unwrap(response.data);
}

// [migrasi SSO K9] Registrasi pasien mandiri DIMATIKAN — auto-provision via SSO saja.
export async function registerPatient(): Promise<never> { throw new Error("Registrasi mandiri dimatikan — hubungi admin"); }

export async function fetchMe() {
  const response = await api.get<ApiEnvelope<AuthUser>>("/auth/me");
  return unwrap<AuthUser>(response.data);
}

/** [Batch 2 / A + UAT 28] Payload pasien — MRN auto saat create, NIK + gender MALE/FEMALE wajib. */
export type PatientPayload = {
  mrn?: string;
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
  guarantorPersonName?: string;
  guarantorPersonPhone?: string;
  guarantorPersonAddress?: string;
  /** Hanya untuk ADMIN_SSO — principal internal akan ditolak 403 oleh BE. */
  hospitalId?: string;
};

export async function listPatients(params?: { page?: number; limit?: number; q?: string; nik?: string; phone?: string }) {
  const response = await api.get<ApiEnvelope<Patient[]>>("/patients", { params });
  return unwrapPaginated<Patient>(response.data as ApiEnvelope<Patient[]>);
}

export async function getPatient(id: string) {
  const response = await api.get<ApiEnvelope<Patient>>(`/patients/${id}`);
  return unwrap<Patient>(response.data);
}

export async function createPatient(input: PatientPayload) {
  const response = await api.post<ApiEnvelope<Patient>>("/patients", input);
  return unwrap<Patient>(response.data);
}

export async function updatePatient(id: string, input: Partial<PatientPayload>) {
  const response = await api.put<ApiEnvelope<Patient>>(`/patients/${id}`, input);
  return unwrap<Patient>(response.data);
}

export async function deletePatient(id: string) {
  const response = await api.delete<ApiEnvelope<{ id: string }>>(`/patients/${id}`);
  return unwrap<{ id: string }>(response.data);
}

export async function listDoctors(params?: { page?: number; limit?: number; q?: string; departmentId?: string }) {
  const response = await api.get<ApiEnvelope<Doctor[]>>("/doctors", { params });
  return unwrapPaginated<Doctor>(response.data as ApiEnvelope<Doctor[]>);
}

export async function createDoctor(input: {
  code?: string;
  name: string;
  specialty?: string;
  phone?: string;
}) {
  const response = await api.post<ApiEnvelope<Doctor>>("/doctors", input);
  return unwrap<Doctor>(response.data);
}

export async function deleteDoctor(id: string) {
  const response = await api.delete<ApiEnvelope<{ id: string }>>(`/doctors/${id}`);
  return unwrap<{ id: string }>(response.data);
}

export async function listAppointments(params?: {
  page?: number;
  limit?: number;
  q?: string;
  doctorId?: string;
  date?: string;
}) {
  const response = await api.get<ApiEnvelope<Appointment[]>>("/appointments", { params });
  return unwrapPaginated<Appointment>(response.data as ApiEnvelope<Appointment[]>);
}

export async function listMyAppointments(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<Appointment[]>>("/appointments/me", { params });
  return unwrapPaginated<Appointment>(response.data as ApiEnvelope<Appointment[]>);
}

export async function createAppointment(input: {
  patientId: string;
  doctorId: string;
  departmentId?: string;
  scheduledAt: string;
  notes?: string;
}) {
  const response = await api.post<ApiEnvelope<Appointment>>("/appointments", input);
  return unwrap<Appointment>(response.data);
}

export async function createMyAppointment(input: {
  doctorId: string;
  scheduledAt: string;
  notes?: string;
}) {
  const response = await api.post<ApiEnvelope<Appointment>>("/appointments/me", input);
  return unwrap<Appointment>(response.data);
}

export async function getMyPatient() {
  const response = await api.get<ApiEnvelope<Patient>>("/patients/me");
  return unwrap<Patient>(response.data);
}

export async function updateAppointment(
  id: string,
  input: { patientId?: string; doctorId?: string; departmentId?: string; scheduledAt?: string; notes?: string }
) {
  const response = await api.put<ApiEnvelope<Appointment>>(`/appointments/${id}`, input);
  return unwrap<Appointment>(response.data);
}

export async function setAppointmentStatus(id: string, status: AppointmentStatus) {
  const response = await api.put<ApiEnvelope<Appointment>>(`/appointments/${id}/status`, { status });
  return unwrap<Appointment>(response.data);
}

export async function listQueues(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<QueueEntry[]>>("/queues", { params });
  return unwrapPaginated<QueueEntry>(response.data as ApiEnvelope<QueueEntry[]>);
}

export async function queueDashboard(date?: string) {
  const response = await api.get<ApiEnvelope<QueueEntry[]>>("/queues/dashboard", {
    params: date ? { date } : undefined
  });
  return unwrap<QueueEntry[]>(response.data);
}

export async function createQueueEntry(input: {
  patientId: string;
  doctorId?: string;
  departmentId?: string;
  date: string;
}) {
  const response = await api.post<ApiEnvelope<QueueEntry>>("/queues", input);
  return unwrap<QueueEntry>(response.data);
}

export async function setQueueStatus(id: string, status: QueueStatus) {
  const response = await api.put<ApiEnvelope<QueueEntry>>(`/queues/${id}/status`, { status });
  return unwrap<QueueEntry>(response.data);
}

export async function listMedicines(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<Medicine[]>>("/medicines", { params });
  return unwrapPaginated<Medicine>(response.data as ApiEnvelope<Medicine[]>);
}

export async function createMedicine(input: {
  sku: string;
  name: string;
  unit?: string;
  stock: number;
  price: number;
}) {
  const response = await api.post<ApiEnvelope<Medicine>>("/medicines", input);
  return unwrap<Medicine>(response.data);
}

export async function deleteMedicine(id: string) {
  const response = await api.delete<ApiEnvelope<{ id: string }>>(`/medicines/${id}`);
  return unwrap<{ id: string }>(response.data);
}

export async function listVisits(params?: { jalur?: VisitJalur; page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<Visit[]>>("/visits", { params });
  return unwrapPaginated<Visit>(response.data as ApiEnvelope<Visit[]>);
}

export async function listMyVisits(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<Visit[]>>("/visits/me", { params });
  return unwrapPaginated<Visit>(response.data as ApiEnvelope<Visit[]>);
}

// ── [SA-SIMRS-0033] Klien internal halaman Kunjungan (pintu /visits, BUKAN /pathways/*) ──

export async function getVisit(id: string): Promise<VisitDetail> {
  const response = await api.get<ApiEnvelope<VisitDetail>>(`/visits/${id}`);
  return unwrap<VisitDetail>(response.data);
}

/** [D1] Form v1 tanpa penjamin → guarantorId null (UMUM/MANDIRI). */
export async function createVisit(input: {
  patientId: string;
  doctorId: string;
  departmentId?: string;
  jalur: VisitJalur;
  complaint?: string;
}): Promise<VisitDetail> {
  const response = await api.post<ApiEnvelope<VisitDetail>>("/visits", input);
  return unwrap<VisitDetail>(response.data);
}

export async function upsertVisitAssessment(id: string, notes: string): Promise<{ id: string }> {
  const response = await api.post<ApiEnvelope<{ id: string }>>(`/visits/${id}/assessment`, { notes });
  return unwrap<{ id: string }>(response.data);
}

export async function upsertVisitTriage(
  id: string,
  input: { notes?: string; actionReferred?: boolean }
): Promise<{ id: string }> {
  const response = await api.post<ApiEnvelope<{ id: string }>>(`/visits/${id}/triage`, input);
  return unwrap<{ id: string }>(response.data);
}

export async function updateVisitAdmission(
  id: string,
  input: { reason?: string; careReferred?: boolean }
): Promise<{ id: string }> {
  const response = await api.patch<ApiEnvelope<{ id: string }>>(`/visits/${id}/admission`, input);
  return unwrap<{ id: string }>(response.data);
}

/** [F5] Penanda + rekam penutupan (GET /visits/:id/closure). */
export async function getVisitClosure(id: string): Promise<VisitClosureState> {
  const response = await api.get<ApiEnvelope<VisitClosureState>>(`/visits/${id}/closure`);
  return unwrap<VisitClosureState>(response.data);
}

/** [F5] Catat/koreksi PULANG | DISCHARGE | RUJUKAN sebelum Visit ditutup. */
export async function recordVisitClosure(
  id: string,
  input: { type: VisitClosureType; destination?: string; notes?: string }
): Promise<VisitClosure & { endedAt: string | null }> {
  const response = await api.post<ApiEnvelope<VisitClosure & { endedAt: string | null }>>(
    `/visits/${id}/closure`,
    input
  );
  return unwrap<VisitClosure & { endedAt: string | null }>(response.data);
}

/** [F5] Akhiri kunjungan — BE memeriksa penanda, tagihan, RME FINAL & resume. */
export async function endVisit(id: string): Promise<VisitClosureState> {
  const response = await api.put<ApiEnvelope<VisitClosureState>>(`/visits/${id}/end`);
  return unwrap<VisitClosureState>(response.data);
}

/** [F6 / D5] Baca resume per Visit melalui pintu internal. */
export async function getVisitResume(id: string): Promise<VisitResume> {
  const response = await api.get<ApiEnvelope<VisitResume>>(`/visits/${id}/resume`);
  return unwrap<VisitResume>(response.data);
}

/** [SA-SIMRS-0037] Field SOAP persis DTO create/update medical-records. */
export type MedicalRecordInput = {
  chiefComplaint?: string;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
};

export async function getMedicalRecordByVisit(visitId: string): Promise<MedicalRecord> {
  const response = await api.get<ApiEnvelope<MedicalRecord>>(`/medical-records/visit/${visitId}`);
  return unwrap<MedicalRecord>(response.data);
}

export async function createMedicalRecord(
  visitId: string,
  input: MedicalRecordInput
): Promise<MedicalRecord> {
  const response = await api.post<ApiEnvelope<MedicalRecord>>(`/medical-records/visit/${visitId}`, input);
  return unwrap<MedicalRecord>(response.data);
}

export async function updateMedicalRecord(
  id: string,
  input: MedicalRecordInput
): Promise<MedicalRecord> {
  const response = await api.patch<ApiEnvelope<MedicalRecord>>(`/medical-records/${id}`, input);
  return unwrap<MedicalRecord>(response.data);
}

export async function finalizeMedicalRecord(id: string): Promise<MedicalRecord> {
  const response = await api.post<ApiEnvelope<MedicalRecord>>(`/medical-records/${id}/finalize`, {});
  return unwrap<MedicalRecord>(response.data);
}

export type BillingVisitOption = {
  id: string;
  startedAt: string;
  patient: { id: string; mrn: string; name: string };
  doctor?: { id: string; name: string } | null;
  department?: { id: string; name: string } | null;
};

/** [D3 / F-01] Endpoint khusus kasir: kunjungan terbuka tanpa invoice, tenant sesi. */
export async function listBillingVisitOptions(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<BillingVisitOption[]>>("/billing/visit-options", { params });
  return unwrapPaginated<BillingVisitOption>(response.data as ApiEnvelope<BillingVisitOption[]>);
}

export async function listBilling(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<BillingInvoice[]>>("/billing", { params });
  return unwrapPaginated<BillingInvoice>(response.data as ApiEnvelope<BillingInvoice[]>);
}

export async function listMyBilling(params?: {
  page?: number;
  limit?: number;
  q?: string;
  status?: string;
}) {
  const response = await api.get<ApiEnvelope<BillingInvoice[]>>("/billing/me", { params });
  return unwrapPaginated<BillingInvoice>(response.data as ApiEnvelope<BillingInvoice[]>);
}

export async function listMyLaboratoryOrders(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<LaboratoryOrder[]>>("/laboratory/orders/me", { params });
  return unwrapPaginated<LaboratoryOrder>(response.data as ApiEnvelope<LaboratoryOrder[]>);
}

export async function listLaboratoryOrders(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<LaboratoryOrder[]>>("/laboratory/orders", { params });
  return unwrapPaginated<LaboratoryOrder>(response.data as ApiEnvelope<LaboratoryOrder[]>);
}

export async function laboratoryDailySummary(date?: string) {
  const response = await api.get<ApiEnvelope<DailyOrderSummary>>("/laboratory/orders/dashboard/summary", {
    params: date ? { date } : undefined
  });
  return unwrap<DailyOrderSummary>(response.data);
}

export async function createLaboratoryOrder(input: {
  visitId: string;
  doctorId: string;
  testType: string;
  notes?: string;
}) {
  const response = await api.post<ApiEnvelope<LaboratoryOrder>>("/laboratory/orders", input);
  return unwrap<LaboratoryOrder>(response.data);
}

export async function setLaboratoryOrderStatus(
  id: string,
  status: "MENUNGGU" | "PROSES" | "SELESAI" | "BATAL"
) {
  const response = await api.put<ApiEnvelope<LaboratoryOrder>>(`/laboratory/orders/${id}/status`, {
    status
  });
  return unwrap<LaboratoryOrder>(response.data);
}

export async function addLaboratoryResult(
  id: string,
  input: {
    parameter: string;
    value: string;
    unit?: string;
    normalRange?: string;
    notes?: string;
  }
) {
  const response = await api.post<ApiEnvelope<LaboratoryOrder>>(`/laboratory/orders/${id}/results`, input);
  return unwrap<LaboratoryOrder>(response.data);
}

export async function listRadiologyOrders(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<RadiologyOrder[]>>("/radiology/orders", { params });
  return unwrapPaginated<RadiologyOrder>(response.data as ApiEnvelope<RadiologyOrder[]>);
}

export async function radiologyDailySummary(date?: string) {
  const response = await api.get<ApiEnvelope<DailyOrderSummary>>("/radiology/orders/dashboard/summary", {
    params: date ? { date } : undefined
  });
  return unwrap<DailyOrderSummary>(response.data);
}

export async function createRadiologyOrder(input: {
  visitId: string;
  doctorId: string;
  examType: string;
  notes?: string;
}) {
  const response = await api.post<ApiEnvelope<RadiologyOrder>>("/radiology/orders", input);
  return unwrap<RadiologyOrder>(response.data);
}

export async function setRadiologyOrderStatus(
  id: string,
  status: "MENUNGGU" | "PROSES" | "SELESAI" | "BATAL"
) {
  const response = await api.put<ApiEnvelope<RadiologyOrder>>(`/radiology/orders/${id}/status`, {
    status
  });
  return unwrap<RadiologyOrder>(response.data);
}

export async function addRadiologyResult(
  id: string,
  input: {
    description: string;
    impression?: string;
    filePath?: string;
  }
) {
  const response = await api.post<ApiEnvelope<RadiologyOrder>>(`/radiology/orders/${id}/results`, input);
  return unwrap<RadiologyOrder>(response.data);
}

export async function createInvoice(input: {
  visitId: string;
  items?: Array<{ name: string; qty: number; price: number }>;
}) {
  const response = await api.post<ApiEnvelope<BillingInvoice>>("/billing/invoices", input);
  return unwrap<BillingInvoice>(response.data);
}

export async function markInvoicePaid(id: string) {
  const response = await api.put<ApiEnvelope<BillingInvoice>>(`/billing/invoices/${id}/paid`);
  return unwrap<BillingInvoice>(response.data);
}

export async function listUsers() {
  const response = await api.get<ApiEnvelope<User[]>>("/users");
  return unwrap<User[]>(response.data);
}

/** [Batch 2 / K7] Ubah user; `hospitalId` hanya diproses BE untuk ADMIN_SSO. */
export async function updateUser(
  id: string,
  input: { name?: string; email?: string; status?: "ACTIVE" | "DISABLED"; hospitalId?: string | null }
): Promise<User> {
  const response = await api.put<ApiEnvelope<User>>(`/users/${id}`, input);
  return unwrap<User>(response.data);
}

export async function createUser(input: {
  email: string;
  name: string;
  roleKeys?: string[];
}) {
  const response = await api.post<ApiEnvelope<User>>("/users", input);
  return unwrap<User>(response.data);
}

export async function listRoles() {
  const response = await api.get<ApiEnvelope<Role[]>>("/roles");
  return unwrap<Role[]>(response.data);
}

export async function createRole(input: { key: string; name: string; description?: string }) {
  const response = await api.post<ApiEnvelope<Role>>("/roles", input);
  return unwrap<Role>(response.data);
}

export async function setRolePermissions(roleId: string, permissionKeys: string[]) {
  const response = await api.put<ApiEnvelope<Role>>(`/roles/${roleId}/permissions`, {
    permissionKeys
  });
  return unwrap<Role>(response.data);
}

export async function listPermissions() {
  const response = await api.get<ApiEnvelope<Permission[]>>("/permissions");
  return unwrap<Permission[]>(response.data);
}

// ─────────────────────────── [F4] admin users & roles ───────────────────────────

/** Daftar RS untuk select undangan; admin SSO tidak perlu punya hospitalId sendiri. */
export async function listHospitals(): Promise<HospitalRef[]> {
  const response = await api.get<ApiEnvelope<HospitalRef[]>>("/hospitals");
  return unwrap<HospitalRef[]>(response.data);
}

/** Undang staf internal: TANPA password default; token aktivasi dikembalikan sekali. */
export async function inviteUser(input: {
  email: string;
  name: string;
  roleKeys: string[];
  hospitalId?: string;
}): Promise<InviteUserResult> {
  const response = await api.post<ApiEnvelope<InviteUserResult>>("/admin/users/invite", input);
  return unwrap<InviteUserResult>(response.data);
}

/** Reset password: token sekali pakai + semua sesi user dicabut BE. */
export async function resetUserPassword(userId: string): Promise<ResetPasswordResult> {
  const response = await api.post<ApiEnvelope<ResetPasswordResult>>(`/admin/users/${userId}/reset-password`);
  return unwrap<ResetPasswordResult>(response.data);
}

export async function listAdminRoles(): Promise<Role[]> {
  const response = await api.get<ApiEnvelope<Role[]>>("/admin/roles");
  return unwrap<Role[]>(response.data);
}

export async function createAdminRole(input: {
  key: string;
  name: string;
  description?: string;
}): Promise<Role> {
  const response = await api.post<ApiEnvelope<Role>>("/admin/roles", input);
  return unwrap<Role>(response.data);
}

export async function setAdminRolePermissions(roleId: string, permissionKeys: string[]): Promise<Role> {
  const response = await api.put<ApiEnvelope<Role>>(`/admin/roles/${roleId}/permissions`, { permissionKeys });
  return unwrap<Role>(response.data);
}

/** Publik: pakai token aktivasi/reset untuk menetapkan password internal. */
export async function activateInternalAccount(token: string, newPassword: string): Promise<{ message: string }> {
  const response = await api.post<ApiEnvelope<{ message: string }>>("/auth/internal/activate", { token, newPassword });
  return unwrap<{ message: string }>(response.data);
}

export async function listFiles(params?: { page?: number; limit?: number; q?: string }) {
  const response = await api.get<ApiEnvelope<FileObject[]>>("/files", { params });
  return unwrapPaginated<FileObject>(response.data as ApiEnvelope<FileObject[]>);
}

export async function uploadFile(file: File) {
  const form = new FormData();
  form.append("file", file);

  const response = await api.post<ApiEnvelope<FileObject>>("/files/upload", form, {
    headers: {
      "Content-Type": "multipart/form-data"
    }
  });

  return unwrap<FileObject>(response.data);
}

export async function downloadFile(id: string) {
  const response = await api.get<Blob>(`/files/${id}/download`, {
    responseType: "blob"
  });
  return response.data;
}

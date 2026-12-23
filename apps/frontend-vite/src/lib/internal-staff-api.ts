/**
 * @file internal-staff-api.ts — [SA-SIMRS-0028 / sec F-1] klien pengelolaan
 *   staf RS melalui pintu INTERNAL (`/v1/auth/internal/*`) untuk HOSPITAL_ADMIN.
 * @path apps/frontend-vite/src/lib/internal-staff-api.ts
 * @description Memakai `fetch` + `credentials: "include"` +
 *   `internalMutationHeaders()` (double-submit CSRF) untuk SEMUA mutasi —
 *   BUKAN axios, TANPA `/users` / `/admin/users` (SSO-only), TANPA query
 *   `listHospitals`, TANPA token di JS/storage/console.
 *   Tenant & actor ditentukan server dari sesi `simrs_staff`.
 * @see plan/sa_simrs_0028_staff_tenant_users.md §FE Impact 3
 * @see plan/sec_simrs_0028_staff_tenant_users.md (F-1)
 */

import { RATE_LIMIT_MESSAGE } from "@/lib/query-retry";
import type { AuthTokenOnce, ResetPasswordResult } from "@/lib/types";

import { internalMutationHeaders } from "./internal-auth-api";
import { fetchInternalHospital, type InternalHospitalProfile } from "./internal-hospital-api";

/** Reuse state murni tab/modal berstate tanpa mengubah modul aslinya (SA D9). */
export {
  adminModalReducer,
  canOpenAdminModal,
  initialAdminModalState,
  isAdminTab,
  isModalCloseLocked,
  modalAriaBusy,
  modalFeedbackRole
} from "./admin/users-roles-ui";

/** Allow-list pintu internal: tanpa hospitalId, passwordHash, supabaseSub, PHI. */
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

export type AssignableRole = { key: string; name: string };

export type CreateInternalStaffResult = {
  id: string;
  email: string;
  name: string;
  roles: string[];
  activation: AuthTokenOnce;
};

export type InternalStaffCreateInput = {
  email: string;
  name: string;
  roleKeys: string[];
};

export type InternalStaffUpdateInput = {
  name?: string;
  email?: string;
  status?: "ACTIVE" | "DISABLED";
  /** [SA-SIMRS-0030] SATU peran opsional (replace); tidak ada roleKeys[]. */
  roleKey?: string;
};

export type InternalHospitalProfileView = InternalHospitalProfile;

type ApiError = Error & { status?: number; code?: string };

async function readError(response: Response): Promise<ApiError> {
  let message = response.status === 429 ? RATE_LIMIT_MESSAGE : "Permintaan gagal. Coba lagi.";
  let code = "";
  try {
    const body = (await response.json()) as {
      message?: string;
      code?: string;
      error?: { message?: string; code?: string };
    };
    message = body?.error?.message ?? body?.message ?? message;
    code = body?.error?.code ?? body?.code ?? "";
  } catch {
    // respons bukan JSON — pakai pesan generik.
  }
  const error = new Error(message) as ApiError;
  error.status = response.status;
  error.code = code;
  return error;
}

function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

/** GET /v1/auth/internal/staff — loop paginasi sampai < 100 (maks 10 halaman). */
export async function fetchInternalStaff(): Promise<InternalStaffUser[]> {
  const rows: InternalStaffUser[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const response = await fetch(`/v1/auth/internal/staff?limit=100&page=${page}`, {
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json" }
    });
    if (!response.ok) throw await readError(response);
    const chunk = unwrap<InternalStaffUser[]>(await response.json());
    rows.push(...chunk);
    if (chunk.length < 100) break;
  }
  return rows;
}

/** GET /v1/auth/internal/staff/assignable-roles — katalog 7 role operasional. */
export async function fetchAssignableStaffRoles(): Promise<AssignableRole[]> {
  const response = await fetch("/v1/auth/internal/staff/assignable-roles", {
    method: "GET",
    credentials: "include",
    headers: { accept: "application/json" }
  });
  if (!response.ok) throw await readError(response);
  return unwrap<AssignableRole[]>(await response.json());
}

/** POST /v1/auth/internal/staff — tenant otomatis dari sesi, token aktivasi sekali. */
export async function createInternalStaff(
  input: InternalStaffCreateInput
): Promise<CreateInternalStaffResult> {
  const response = await fetch("/v1/auth/internal/staff", {
    method: "POST",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input)
  });
  if (!response.ok) throw await readError(response);
  return unwrap<CreateInternalStaffResult>(await response.json());
}

/** PUT /v1/auth/internal/staff/:id — nama/email/status dan/atau SATU roleKey. */
export async function updateInternalStaff(
  id: string,
  input: InternalStaffUpdateInput
): Promise<InternalStaffUser> {
  const response = await fetch(`/v1/auth/internal/staff/${encodeURIComponent(id)}`, {
    method: "PUT",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input)
  });
  if (!response.ok) throw await readError(response);
  return unwrap<InternalStaffUser>(await response.json());
}

/** POST /v1/auth/internal/password/forgot — reset / kirim ulang tautan aktivasi. */
export async function requestStaffPasswordReset(userId: string): Promise<ResetPasswordResult> {
  const response = await fetch("/v1/auth/internal/password/forgot", {
    method: "POST",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ userId })
  });
  if (!response.ok) throw await readError(response);
  return unwrap<ResetPasswordResult>(await response.json());
}

/** Reuse klien profil RS milik sesi (tanpa query /hospitals lintas tenant). */
export async function fetchInternalHospitalProfile(): Promise<InternalHospitalProfileView> {
  return fetchInternalHospital();
}

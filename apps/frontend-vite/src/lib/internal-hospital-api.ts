/**
 * @file internal-hospital-api.ts — [SA-SIMRS-0027 / DEV-0045] klien profil RS
 *   milik sesi melalui pintu internal Nathara SIMRS.
 * @path apps/frontend-vite/src/lib/internal-hospital-api.ts
 * @description HANYA `/v1/auth/internal/hospital` — TIDAK memakai `/hospitals*`
 *   (lintas tenant) atau `/system/settings` (SSO-only). Mutasi memakai
 *   `internalMutationHeaders()` (double-submit CSRF) + `credentials: "include"`.
 *   Tanpa token di JS/localStorage/sessionStorage.
 * @see plan/sa_simrs_0027_hospital_profile.md §FE Impact
 */

import { internalMutationHeaders } from "@/lib/internal-auth-api";

export type InternalHospitalProfile = {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
};

export type InternalHospitalProfileInput = Partial<
  Pick<InternalHospitalProfile, "name" | "address" | "phone" | "email">
>;

type ApiError = Error & { status?: number };

async function readError(response: Response): Promise<ApiError> {
  let message = "Permintaan gagal. Coba lagi.";
  try {
    const body = (await response.json()) as { message?: string };
    if (body?.message) message = body.message;
  } catch {
    // respons bukan JSON — pakai pesan generik.
  }
  const error = new Error(message) as ApiError;
  error.status = response.status;
  return error;
}

function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

/** GET /v1/auth/internal/hospital — RS milik sesi (allow-list 6 field). */
export async function fetchInternalHospital(): Promise<InternalHospitalProfile> {
  const response = await fetch("/v1/auth/internal/hospital", {
    method: "GET",
    credentials: "include",
    headers: { accept: "application/json" }
  });
  if (!response.ok) throw await readError(response);
  return unwrap<InternalHospitalProfile>(await response.json());
}

/** PATCH /v1/auth/internal/hospital — 4 field kontak institusi saja. */
export async function updateInternalHospital(
  input: InternalHospitalProfileInput
): Promise<InternalHospitalProfile> {
  const response = await fetch("/v1/auth/internal/hospital", {
    method: "PATCH",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input)
  });
  if (!response.ok) throw await readError(response);
  return unwrap<InternalHospitalProfile>(await response.json());
}

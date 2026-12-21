/**
 * @file internal-profile-api.ts — [SA-SIMRS-0026 / FASE A] wiring kecil untuk
 *   halaman `/dashboard/profile` (door internal).
 * @path apps/frontend-vite/src/lib/internal-profile-api.ts
 * @description HANYA endpoint internal existing — TIDAK ada request ke
 *   `/auth/me` / `/auth/profile` (SSO-only). Mutation memakai double-submit CSRF
 *   yang sudah ada di `internalMutationHeaders()`.
 */
import { fetchInternalMe, internalMutationHeaders } from "@/lib/internal-auth-api";
import type { AuthUser } from "@/lib/types";

export type InternalSessionView = {
  id: string;
  deviceInfo: string | null;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  isCurrent: boolean;
};

type ApiError = Error & { status?: number };

async function readError(response: Response): Promise<ApiError> {
  let message = "Permintaan gagal. Coba lagi.";
  try {
    const body = (await response.json()) as { message?: string };
    if (body?.message) message = body.message;
  } catch {
    // respons bukan JSON — pakai pesan generik (tanpa membocorkan detail).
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

/** GET /v1/auth/internal/sessions — milik sendiri, tanpa token/hash. */
export async function listInternalSessions(): Promise<InternalSessionView[]> {
  const response = await fetch("/v1/auth/internal/sessions", {
    method: "GET",
    credentials: "include",
    headers: { accept: "application/json" }
  });
  if (!response.ok) throw await readError(response);
  return unwrap<InternalSessionView[]>(await response.json());
}

/** DELETE /v1/auth/internal/sessions — cabut satu sesi lain / semua sesi lain. */
export async function revokeInternalSession(sessionId?: string): Promise<void> {
  const response = await fetch("/v1/auth/internal/sessions", {
    method: "DELETE",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(sessionId ? { sessionId } : {})
  });
  if (!response.ok) throw await readError(response);
}

/** POST /v1/auth/internal/password/change — policy 12 char ditegakkan BE. */
export async function changeInternalPassword(currentPassword: string, newPassword: string): Promise<void> {
  const response = await fetch("/v1/auth/internal/password/change", {
    method: "POST",
    credentials: "include",
    headers: internalMutationHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ currentPassword, newPassword })
  });
  if (!response.ok) throw await readError(response);
}

/** Profil read-only dari pintu internal (bukan `/auth/me`). */
export function fetchInternalProfile(): Promise<AuthUser | null> {
  return fetchInternalMe();
}

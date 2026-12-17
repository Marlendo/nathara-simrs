/**
 * @file internal-auth-api.ts — [F3] Klien pintu internal Nathara SIMRS.
 * @path apps/frontend-vite/src/lib/internal-auth-api.ts
 * @description POST /v1/auth/internal/login (publik), GET /v1/auth/internal/me
 *   (guard FE), baca cookie `simrs_csrf` untuk double-submit. Cookie httpOnly
 *   `simrs_staff` TIDAK pernah dibaca JS. TANPA token localStorage/sessionStorage.
 *   Memakai `fetch` native (bukan axios) agar interceptor 401 global tidak
 *   menimpa error inline halaman login.
 * @see plan/sa_simrs_0020_f1_contract.md §3, §4, §6.1, §6.2 · §7
 */

import { SessionHttpError } from "@/lib/api";
import {
  mapInternalLoginError,
  type InternalLoginError
} from "@/lib/internal-auth-errors";
import type { AuthUser } from "@/lib/types";

const CSRF_COOKIE = "simrs_csrf";
const ME_URL = "/v1/auth/internal/me";
const LOGIN_URL = "/v1/auth/internal/login";

type InternalMePayload = {
  kind?: string;
  user: {
    id: string;
    email: string;
    name: string;
    hospitalId?: string | null;
    departmentId?: string | null;
    status?: "ACTIVE" | "DISABLED";
  };
  roles?: string[];
  permissions?: string[];
};

export type InternalLoginOutcome = { ok: true } | { ok: false; error: InternalLoginError };

/** Baca cookie CSRF (sengaja NON-HttpOnly). Tidak pernah membaca `simrs_staff`. */
export function readCsrfToken(): string {
  if (typeof document === "undefined") return "";
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === CSRF_COOKIE) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return "";
}

/** Header mutasi internal: kirim token HANYA bila cookie sudah ada (double-submit). */
export function internalMutationHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json", ...extra };
  const csrf = readCsrfToken();
  if (csrf) headers["X-CSRF-Token"] = csrf;
  return headers;
}

/**
 * Login internal. Respons sukses = cookie httpOnly yang ditetapkan BE; body
 * TIDAK mengandung token. Origin/Sec-Fetch-Site dikirim otomatis oleh browser.
 */
export async function internalLogin(email: string, password: string): Promise<InternalLoginOutcome> {
  let response: Response;
  try {
    response = await fetch(LOGIN_URL, {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        ...internalMutationHeaders()
      },
      body: JSON.stringify({ email, password })
    });
  } catch {
    return {
      ok: false,
      error: mapInternalLoginError({ status: 0, code: "network-error" })
    };
  }

  if (response.ok) return { ok: true };

  let code = "";
  let message = "";
  try {
    const payload = (await response.json()) as {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
    };
    code = payload?.error?.code ?? payload?.code ?? "";
    message = payload?.error?.message ?? payload?.message ?? "";
  } catch {
    // Body bukan JSON — tetap pakai kode/status.
  }
  return {
    ok: false,
    error: mapInternalLoginError({
      status: response.status,
      code,
      message,
      retryAfter: response.headers.get("Retry-After")
    })
  };
}

/** Principal internal → bentuk `AuthUser` yang dipakai shell/navigasi existing. */
function toAuthUser(payload: InternalMePayload): AuthUser {
  return {
    id: payload.user.id,
    email: payload.user.email,
    name: payload.user.name,
    status: payload.user.status === "ACTIVE" ? "ACTIVE" : "DISABLED",
    roles: Array.isArray(payload.roles) ? payload.roles : [],
    permissions: Array.isArray(payload.permissions) ? payload.permissions : [],
    hospitalId: payload.user.hospitalId ?? null,
    departmentId: payload.user.departmentId ?? null
    // sengaja TANPA `ssoPrincipal`: internal TIDAK pernah short-circuit admin.
  };
}

/**
 * GET /v1/auth/internal/me. 401 → null (default deny di guard). 403/429/503
 * → SessionHttpError agar perilaku sama dengan pintu SSO (403/503/cooldown).
 */
export async function fetchInternalMe(): Promise<AuthUser | null> {
  const response = await fetch(ME_URL, {
    method: "GET",
    credentials: "include",
    headers: { accept: "application/json" }
  });
  if (response.status === 401) return null;
  if (response.status === 403) throw new SessionHttpError(403);
  if (response.status === 429) throw new SessionHttpError(429);
  if (response.status === 503) throw new SessionHttpError(503);
  if (!response.ok) return null;
  try {
    const payload = (await response.json()) as InternalMePayload & {
      success?: boolean;
      data?: InternalMePayload;
    };
    const body = payload?.success === true && payload.data ? payload.data : payload;
    if (!body?.user?.id) return null;
    return toAuthUser(body);
  } catch {
    return null;
  }
}

/** Cache in-memory (bukan cache decision), sejajar `ensureSession()` pintu SSO. */
const internalCache: { user: AuthUser | null; promise: Promise<AuthUser | null> | null } = {
  user: null,
  promise: null
};

export function ensureInternalSession(): Promise<AuthUser | null> {
  if (internalCache.user) return Promise.resolve(internalCache.user);
  if (internalCache.promise) return internalCache.promise;
  internalCache.promise = fetchInternalMe()
    .then((user) => {
      internalCache.user = user;
      return user;
    })
    .finally(() => {
      internalCache.promise = null;
    });
  return internalCache.promise;
}

export function invalidateInternalSession(): void {
  internalCache.user = null;
  internalCache.promise = null;
}

/**
 * @file profile-api.ts
 * @path apps/frontend/src/lib/profile-api.ts
 * @description API client profil pengguna.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { api } from "./api";
import { fetchActiveSession } from "./auth-session";
import type { AuthUser } from "./types";

type ApiEnvelope<T> = { success?: boolean; data?: T };

export type UserProfile = {
  id: string;
  email: string;
  name: string;
  /** SA-SIMRS-0017: "" = fallback/sintetis → helper displayName. */
  displayName?: string;
  /** SA-SIMRS-0017: false = email internal/sintetis, jangan tampilkan di form. */
  hasUsableEmail?: boolean;
  status: string;
  roles: string[];
  permissions: string[];
  /** [Batch 2 / A] hospitalId di form pasien HANYA untuk ADMIN_SSO. */
  ssoPrincipal?: "ADMIN_SSO" | "STANDARD";
  hospitalId?: string | null;
  departmentId?: string | null;
  hospital?: { id: string; code: string; name: string } | null;
  department?: { id: string; code: string; name: string } | null;
  avatarUrl?: string | null;
  mfaEnabled: boolean;
  lastLoginAt?: string | null;
};

export type UpdateProfileInput = {
  name?: string;
  email?: string;
  // [migrasi SSO] password DIHAPUS — kredensial dikelola via SSO IdP, bukan API ini.
};

function unwrap<T>(payload: ApiEnvelope<T> | T): T {
  if (payload && typeof payload === "object" && "data" in payload && payload.data !== undefined) {
    return payload.data as T;
  }
  return payload as T;
}

/** SA-0022 F4: petakan principal dua pintu ke bentuk profil yang dipakai UI. */
function fromActiveSession(user: AuthUser): UserProfile {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    displayName: user.displayName,
    hasUsableEmail: user.hasUsableEmail,
    status: user.status,
    roles: user.roles ?? [],
    permissions: user.permissions ?? [],
    ssoPrincipal: user.ssoPrincipal,
    hospitalId: user.hospitalId,
    departmentId: user.departmentId,
    hospital: user.hospital,
    department: user.department,
    avatarUrl: null,
    mfaEnabled: user.mfaEnabled ?? false,
    lastLoginAt: user.lastLoginAt
  };
}

export async function getMyProfile(): Promise<UserProfile> {
  try {
    const response = await api.get<ApiEnvelope<UserProfile>>("/auth/me");
    return unwrap(response.data);
  } catch (err) {
    // 401 `/auth/me` WAJAR untuk staff internal (endpoint SSO-only). Interceptor
    // bersama sudah mencegah redirect bila pintu internal sah — di sini profil
    // tetap disajikan lewat resolver dua pintu (SSO menang bila keduanya ada).
    // Default deny dipertahankan: tanpa pintu valid, error asli dilempar.
    if ((err as { response?: { status?: number } })?.response?.status === 401) {
      const user = await fetchActiveSession();
      if (user) return fromActiveSession(user);
    }
    throw err;
  }
}

export async function updateMyProfile(input: UpdateProfileInput): Promise<UserProfile> {
  const response = await api.patch<ApiEnvelope<UserProfile>>("/auth/profile", input);
  return unwrap(response.data);
}

export const ROLE_LABELS: Record<string, string> = {
  SYSTEM_ADMIN: "Admin Sistem",
  HOSPITAL_ADMIN: "Admin Rumah Sakit",
  DOCTOR: "Dokter",
  NURSE: "Perawat",
  CASHIER: "Kasir",
  PHARMACIST: "Apoteker",
  RADIOLOGIST: "Radiologi",
  LAB_ANALYST: "Analis Lab",
  RECEPTIONIST: "Resepsionis",
  PATIENT: "Pasien"
};

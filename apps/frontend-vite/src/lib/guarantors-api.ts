/**
 * @file guarantors-api.ts
 * @path apps/frontend/src/lib/guarantors-api.ts
 * @description [F2] Klien API master Penjamin + label fallback UMUM/MANDIRI (Nathara SIMRS).
 * Semua request memakai `api` (withCredentials → cookie sesi SSO httpOnly). NOL token lokal.
 */

import { api } from "@/lib/api";

export type GuarantorRef = { id: string; code: string; name: string };

/** Penjamin kosong (belum diputus pemilik dokumen, §8 celah 10) — NULL di DB, bukan seed. */
export const GUARANTOR_FALLBACK = "UMUM/MANDIRI";

export function guarantorLabel(guarantor?: GuarantorRef | null): string {
  if (!guarantor) return GUARANTOR_FALLBACK;
  return `${guarantor.code} · ${guarantor.name}`;
}

function unwrapList<T>(payload: unknown): T[] {
  const body = payload as { success?: boolean; data?: T[]; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body ?? []) as T[];
}

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

export async function listGuarantors(): Promise<GuarantorRef[]> {
  const res = await api.get("/guarantors");
  return unwrapList<GuarantorRef>(res.data);
}

export async function createGuarantor(input: { code: string; name: string }): Promise<GuarantorRef> {
  const res = await api.post("/guarantors", input);
  return unwrap<GuarantorRef>(res.data);
}

export async function updateGuarantor(
  id: string,
  input: { code?: string; name?: string }
): Promise<GuarantorRef> {
  const res = await api.patch(`/guarantors/${id}`, input);
  return unwrap<GuarantorRef>(res.data);
}

export async function deleteGuarantor(id: string): Promise<{ id: string }> {
  const res = await api.delete(`/guarantors/${id}`);
  return unwrap<{ id: string }>(res.data);
}

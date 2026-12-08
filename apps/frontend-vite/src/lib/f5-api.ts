/**
 * @file f5-api.ts
 * @path apps/frontend/src/lib/f5-api.ts
 * @description [F5] Klien API penutupan kunjungan (Pulang/Discharge/Rujukan + end).
 * Semua request memakai `api` (withCredentials → cookie sesi SSO httpOnly).
 * NOL token lokal, NOL login lokal, NOL portal pasien.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type F5ClosureType = "PULANG" | "DISCHARGE" | "RUJUKAN";

export type F5Closure = {
  id: string;
  visitId: string;
  type: F5ClosureType;
  closedAt: string;
  destination: string | null;
  notes: string | null;
  actorSub: string | null;
  actorLocalId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type F5ClosureState = {
  visitId: string;
  closureType: F5ClosureType | null;
  endedAt: string | null;
  closure: F5Closure | null;
};

export { getApiErrorMessage };

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

/** Penanda + rekam penutupan (GET /visits/:id/closure). */
export async function getClosure(visitId: string): Promise<F5ClosureState> {
  const res = await api.get(`/visits/${visitId}/closure`);
  return unwrap<F5ClosureState>(res.data);
}

/** [AC-2] Catat/koreksi PULANG | DISCHARGE | RUJUKAN sebelum Visit ditutup. */
export async function recordClosure(
  visitId: string,
  input: { type: F5ClosureType; destination?: string; notes?: string }
): Promise<F5Closure & { endedAt: string | null }> {
  const res = await api.post(`/visits/${visitId}/closure`, input);
  return unwrap<F5Closure & { endedAt: string | null }>(res.data);
}

/** [AC-1..4] Akhiri kunjungan — backend memeriksa penanda, tagihan, dan RME. */
export async function endVisit(visitId: string): Promise<F5ClosureState> {
  const res = await api.put(`/visits/${visitId}/end`);
  return unwrap<F5ClosureState>(res.data);
}

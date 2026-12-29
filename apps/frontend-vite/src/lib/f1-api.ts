/**
 * @file f1-api.ts
 * @path apps/frontend/src/lib/f1-api.ts
 * @description [F1 / Opsi B] Klien API Master Ruang/Bed + hunian Nathara SIMRS.
 * [SA-SIMRS-0033] Fungsi `/pathways/visits*` dihapus; halaman internal memakai
 * `lib/simrs-api.ts` (pintu `/visits`). Semua request lewat `api` existing. NOL token lokal.
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";
import type { VisitJalur } from "@/lib/types";

/** [SA-SIMRS-0033] SSOT jalur di lib/types.ts — re-export untuk f3-api & staff-orders. */
export type { VisitJalur } from "@/lib/types";
export type HunianStatus = "TERISI" | "KOSONG" | "NON_AKTIF";

export type F1Room = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  capacity: number;
  occupied: number;
  available: number;
  beds: { id: string; code: string; isActive: boolean; currentVisitId: string | null; status: HunianStatus }[];
};

export type F1Bed = {
  id: string;
  code: string;
  roomId: string;
  isActive: boolean;
  currentVisitId: string | null;
  status: HunianStatus;
  room: { id: string; code: string; name: string };
};

export type F1RoomStatus = {
  room: { id: string; code: string; name: string; hospitalId: string };
  capacity: number;
  occupied: number;
  available: number;
  beds: {
    id: string;
    code: string;
    isActive: boolean;
    status: HunianStatus;
    visit: { id: string; patient: { id: string; mrn: string; name: string } } | null;
  }[];
};

export type F1Occupancy = {
  id: string;
  bedId: string;
  visitId: string;
  startedAt: string;
  endedAt: string | null;
  status: "TERISI" | "SELESAI";
  bed: { id: string; code: string; roomId: string; room: { id: string; code: string; name: string } };
  visit: { id: string; jalur: VisitJalur; patient: { id: string; mrn: string; name: string } };
};

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

function unwrapList<T>(payload: unknown): T[] {
  return unwrap<T[]>(payload) ?? [];
}

export { getApiErrorMessage };

// [SA-SIMRS-0033 §4] Fungsi jalur SSOVisit (/pathways/visits*) DIHAPUS:
// pemanggil hidup bermigrasi ke klien internal simrs-api.ts (listVisits, getVisit,
// createVisit, upsertVisitAssessment, upsertVisitTriage, updateVisitAdmission).

// ── Master Ruang / Bed ──
export async function listRooms() {
  const res = await api.get("/rooms");
  return unwrapList<F1Room>(res.data);
}

export async function createRoom(input: { code: string; name: string; description?: string }) {
  const res = await api.post("/rooms", input);
  return unwrap<F1Room>(res.data);
}

export async function deleteRoom(id: string) {
  const res = await api.delete(`/rooms/${id}`);
  return unwrap<{ id: string }>(res.data);
}

export async function listBeds(params?: { roomId?: string; isActive?: "true" | "false" }) {
  const res = await api.get("/beds", { params });
  return unwrapList<F1Bed>(res.data);
}

export async function createBed(input: { code: string; roomId: string }) {
  const res = await api.post("/beds", input);
  return unwrap<F1Bed>(res.data);
}

export async function setBedActive(id: string, isActive: boolean) {
  const res = await api.patch(`/beds/${id}`, { isActive });
  return unwrap<F1Bed>(res.data);
}

// ── Hunian (masuk / pindah / keluar) ──
export async function listOccupancies(params?: { roomId?: string; visitId?: string; active?: "true" | "false" }) {
  const res = await api.get("/occupancies", { params });
  return unwrapList<F1Occupancy>(res.data);
}

export async function getRoomStatus(roomId: string) {
  const res = await api.get(`/occupancies/rooms/${roomId}`);
  return unwrap<F1RoomStatus>(res.data);
}

export async function checkIn(input: { visitId: string; bedId: string }) {
  const res = await api.post("/occupancies/check-in", input);
  return unwrap<F1Occupancy>(res.data);
}

export async function transfer(input: { visitId: string; toBedId: string; fromBedId?: string }) {
  const res = await api.post("/occupancies/transfer", input);
  return unwrap<F1Occupancy>(res.data);
}

export async function checkOut(input: { visitId: string }) {
  const res = await api.post("/occupancies/check-out", input);
  return unwrap<F1Occupancy>(res.data);
}

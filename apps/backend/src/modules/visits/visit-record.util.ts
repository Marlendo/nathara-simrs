/**
 * @file visit-record.util.ts
 * @path apps/backend/src/modules/visits/visit-record.util.ts
 * @description [SA-SIMRS-0034 §3.3] Pembuatan record Visit + asesmen/triage/admisi
 *   minimum dalam satu transaksi, dipakai bersama oleh VisitsService.create (jalur manual,
 *   termasuk caller existing PathwaysController) dan AppointmentsService.setStatus
 *   (sinkronisasi internal CHECKED_IN → Visit RAJAL).
 */

import { VisitJalur, type Prisma } from "@prisma/client";

export interface CreateVisitRecordInput {
  patientId: string;
  doctorId: string;
  appointmentId?: string | null;
  jalur: VisitJalur;
  complaint?: string | null;
  hospitalId: string;
  departmentId: string | null;
  guarantorId?: string | null;
}

export async function createVisitRecord(tx: Prisma.TransactionClient, input: CreateVisitRecordInput) {
  const created = await tx.visit.create({
    data: {
      patientId: input.patientId,
      doctorId: input.doctorId,
      appointmentId: input.appointmentId ?? null,
      jalur: input.jalur,
      complaint: input.complaint ?? null,
      hospitalId: input.hospitalId,
      departmentId: input.departmentId,
      guarantorId: input.guarantorId ?? null
    }
  });
  // Rajal & IGD: asesmen minimum (IGD reuse struktur — struktur final DITAHAN).
  if (input.jalur === VisitJalur.RAJAL || input.jalur === VisitJalur.IGD) {
    await tx.visitAssessment.create({ data: { visitId: created.id } });
  }
  // IGD WAJIB punya Triage sebelum order (AC-3).
  if (input.jalur === VisitJalur.IGD) {
    await tx.emergencyTriage.create({ data: { visitId: created.id } });
  }
  // Ranap WAJIB punya Admisi + (penempatan dikelola modul hunian Opsi B) sebelum order (AC-4).
  if (input.jalur === VisitJalur.RANAP) {
    await tx.inpatientAdmission.create({ data: { visitId: created.id } });
  }
  return created;
}

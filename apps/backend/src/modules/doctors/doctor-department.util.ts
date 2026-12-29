/**
 * @file doctor-department.util.ts
 * @path apps/backend/src/modules/doctors/doctor-department.util.ts
 * @description [DEV-0061 / SA-SIMRS-0033] Util bersama resolusi dokter & departemen
 *   tenant-safe: dipakai QueuesService dan VisitsService (satu logika, tanpa duplikasi).
 *   F-02 + perbaikan "Doctor not found" (bug 2026-12-29):
 *   - Dokter dengan departmentId terisi WAJIB departemennya milik RS sesi → 404 bila beda RS.
 *   - Dokter tanpa departmentId dicek terhadap jejak RS historis
 *     (Appointment/QueueEntry/Visit): bila pernah terikat RS lain → 404.
 *     Bila tidak pernah terikat RS mana pun, dokter belum memiliki afiliasi RS dan
 *     diikat eksplisit ke RS sesi melalui departemen RS sesi.
 */

import { NotFoundException } from "@nestjs/common";

import type { HospitalContextService } from "../../shared/context/hospital-context.service";
import type { PrismaService } from "../../shared/prisma/prisma.service";

export const CROSS_HOSPITAL_DOCTOR_MESSAGE =
  "Doctor not found in current hospital — dokter dari RS lain tidak dapat digunakan";

/** Rantai departemen hasil: eksplisit → departemen dokter → UMUM RS sesi → default warisan. */
export async function resolveDepartmentId(
  prisma: PrismaService,
  hospitalContext: Pick<HospitalContextService, "getDefaultDepartmentId">,
  inputDepartmentId: string | undefined,
  doctorDepartmentId: string | null,
  hospitalId: string
): Promise<string | null> {
  if (inputDepartmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: inputDepartmentId, hospitalId },
      select: { id: true }
    });
    if (!dept) throw new NotFoundException("Department not found");
    return dept.id;
  }
  if (doctorDepartmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: doctorDepartmentId, hospitalId },
      select: { id: true }
    });
    if (!dept) throw new NotFoundException("Department not found");
    return dept.id;
  }
  const umum = await prisma.department.findFirst({
    where: { hospitalId, code: "UMUM" },
    select: { id: true }
  });
  return umum?.id ?? hospitalContext.getDefaultDepartmentId();
}

/** Validasi dokter terhadap RS sesi + jejak historis; mengembalikan departmentId dokter (boleh null). */
export async function resolveDoctorDepartmentId(
  prisma: PrismaService,
  doctorId: string,
  hospitalId: string
): Promise<string | null> {
  const doctor = await prisma.doctor.findFirst({
    where: { id: doctorId },
    select: { id: true, departmentId: true }
  });
  if (!doctor) throw new NotFoundException("Doctor not found");

  if (doctor.departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: doctor.departmentId, hospitalId },
      select: { id: true }
    });
    if (!dept) throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
    return doctor.departmentId;
  }

  const [crossAppointment, crossQueue, crossVisit] = await Promise.all([
    prisma.appointment.findFirst({
      where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
      select: { id: true }
    }),
    prisma.queueEntry.findFirst({
      where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
      select: { id: true }
    }),
    prisma.visit.findFirst({
      where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
      select: { id: true }
    })
  ]);
  if (crossAppointment || crossQueue || crossVisit) {
    throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
  }
  return null;
}

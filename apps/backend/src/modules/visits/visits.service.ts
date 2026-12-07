/**
 * @file visits.service.ts
 * @path apps/backend/src/modules/visits/visits.service.ts
 * @description Service bisnis visits: logika domain & Prisma. Kunjungan klinis: registrasi kunjungan, diagnosis, hubungan ke rekam medis.
 * [F1] Diskriminator jalur + asesmen/triage/admisi relasional dibuat saat Visit dibuat (AC-2/3/4).
 * Pindah-jalur DITAHAN: `jalur` DITOLAK saat update.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, AuditAction, VisitJalur } from "@prisma/client";

import { toSkipTake } from "../../common/pagination/pagination";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
// [F5] Penutupan eksplisit didelegasikan — service ini TIDAK mengandung cek lunas/RME lagi.
import { VisitClosureService } from "../visit-closure/visit-closure.service";

import { CreateVisitDto } from "./dto/create-visit.dto";
import { ListVisitsDto } from "./dto/list-visits.dto";
import { UpdateVisitDto } from "./dto/update-visit.dto";

@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService,
    private readonly closure: VisitClosureService
  ) {}

  private async ensureRelations(input: CreateVisitDto) {
    const [patient, doctor] = await Promise.all([
      this.prisma.patient.findUnique({ where: { id: input.patientId }, select: { id: true } }),
      this.prisma.doctor.findUnique({ where: { id: input.doctorId }, select: { id: true, departmentId: true } })
    ]);
    if (!patient) throw new NotFoundException("Patient not found");
    if (!doctor) throw new NotFoundException("Doctor not found");

    if (input.appointmentId) {
      const appt = await this.prisma.appointment.findUnique({ where: { id: input.appointmentId } });
      if (!appt) throw new NotFoundException("Appointment not found");
      if (appt.patientId !== input.patientId || appt.doctorId !== input.doctorId) {
        throw new NotFoundException("Appointment does not match patient and doctor");
      }
    }
    return doctor;
  }

  private async ensurePatientProfile(userId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { userId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient profile not found");
    return patient.id;
  }

  /** [F2 / AC-2] Penjamin opsional; bila diisi WAJIB milik RS aktif yang sama dengan Visit. */
  private async ensureGuarantor(guarantorId: string | undefined, hospitalId: string) {
    if (!guarantorId) return;
    const guarantor = await this.prisma.guarantor.findUnique({
      where: { id: guarantorId },
      select: { id: true, hospitalId: true }
    });
    if (!guarantor) throw new NotFoundException("Penjamin tidak ditemukan");
    if (guarantor.hospitalId !== hospitalId) {
      throw new BadRequestException("Penjamin bukan milik rumah sakit aktif");
    }
  }

  async list(query: ListVisitsDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: any = query.jalur ? { jalur: query.jalur } : {};
    if (query.q) {
      where.OR = [
        { patient: { name: { contains: query.q, mode: "insensitive" as const } } },
        { doctor: { name: { contains: query.q, mode: "insensitive" as const } } }
      ];
    }
    const [total, data] = await Promise.all([
      this.prisma.visit.count({ where }),
      this.prisma.visit.findMany({
        where,
        skip,
        take,
        orderBy: { startedAt: "desc" },
        include: {
          patient: { select: { id: true, mrn: true, name: true } },
          doctor: { select: { id: true, code: true, name: true, specialty: true } },
          department: { select: { id: true, code: true, name: true } },
          appointment: { select: { id: true, status: true, scheduledAt: true } },
          invoice: { select: { id: true, number: true, status: true, total: true } },
          // [F2 / AC-2] Penjamin kunjungan; NULL = UMUM/MANDIRI (label di FE).
          guarantor: { select: { id: true, code: true, name: true } }
        }
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async listMine(userId: string, query: ListVisitsDto) {
    const patientId = await this.ensurePatientProfile(userId);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: any = query.jalur ? { patientId, jalur: query.jalur } : { patientId };
    if (query.q) {
      where.OR = [
        { doctor: { name: { contains: query.q, mode: "insensitive" as const } } },
        { complaint: { contains: query.q, mode: "insensitive" as const } },
        { diagnosis: { contains: query.q, mode: "insensitive" as const } }
      ];
    }

    const [total, data] = await Promise.all([
      this.prisma.visit.count({ where }),
      this.prisma.visit.findMany({
        where,
        skip,
        take,
        orderBy: { startedAt: "desc" },
        include: {
          patient: { select: { id: true, mrn: true, name: true } },
          doctor: { select: { id: true, code: true, name: true, specialty: true } },
          appointment: { select: { id: true, status: true, scheduledAt: true } },
          invoice: { select: { id: true, number: true, status: true, total: true } },
          // [F2 / AC-2] Penjamin kunjungan; NULL = UMUM/MANDIRI (label di FE).
          guarantor: { select: { id: true, code: true, name: true } }
        }
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async get(id: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id },
      include: {
        patient: { select: { id: true, mrn: true, name: true } },
        doctor: { select: { id: true, code: true, name: true, specialty: true } },
        department: { select: { id: true, code: true, name: true } },
        appointment: { select: { id: true, status: true, scheduledAt: true } },
        invoice: { include: { items: true } },
        // [F2 / AC-2] Penjamin kunjungan tampil di detail (NULL = UMUM/MANDIRI).
        guarantor: { select: { id: true, code: true, name: true } },
        // [F1] Rantai Poli→Dokter→Asesmen + triage/admisi + hunian (AC-2/3/4, AC-R2).
        assessments: { orderBy: { assessedAt: "desc" } },
        triages: { orderBy: { triagedAt: "desc" } },
        admission: true,
        occupancies: {
          orderBy: { startedAt: "desc" },
          include: { bed: { include: { room: { select: { id: true, code: true, name: true } } } } }
        },
        // [F5 / AC-2] Penanda + rekam penutupan ikut terlihat di detail kunjungan.
        closure: true
      }
    });
    if (!visit) throw new NotFoundException("Visit not found");
    return visit;
  }

  async create(actorId: string | undefined, input: CreateVisitDto) {
    const doctor = await this.ensureRelations(input);
    const hospitalId = this.hospitalContext.getDefaultHospitalId();
    // [F2 / AC-2] Penjamin opsional saat pendaftaran; wajib satu RS dengan Visit bila diisi.
    await this.ensureGuarantor(input.guarantorId, hospitalId);

    // [F1] Poli tujuan eksplisit wajib berada di RS yang sama (AC-2).
    let departmentId = doctor?.departmentId ?? this.hospitalContext.getDefaultDepartmentId();
    if (input.departmentId) {
      const dept = await this.prisma.department.findUnique({
        where: { id: input.departmentId },
        select: { id: true, hospitalId: true }
      });
      if (!dept) throw new NotFoundException("Department not found");
      if (dept.hospitalId !== hospitalId) throw new BadRequestException("Department bukan milik rumah sakit aktif");
      departmentId = dept.id;
    }

    // [F1] Satu transaksi: Visit + record jalur minimum. Tanpa jalur sudah ditolak DTO (400).
    const visit = await this.prisma.$transaction(async (tx) => {
      const created = await tx.visit.create({
        data: {
          patientId: input.patientId,
          doctorId: input.doctorId,
          appointmentId: input.appointmentId,
          jalur: input.jalur,
          complaint: input.complaint,
          hospitalId,
          departmentId,
          // [F2] NULL → UMUM/MANDIRI; bukan data seed, bukan penjamin ganda.
          guarantorId: input.guarantorId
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
    });

    if (input.appointmentId) {
      await this.prisma.appointment.update({
        where: { id: input.appointmentId },
        data: { status: AppointmentStatus.IN_PROGRESS }
      });
    }

    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_UPDATE,
      entity: "Visit",
      entityId: visit.id,
      description: `Visit baru jalur ${input.jalur}`,
      metadata: { jalur: input.jalur, guarantorId: input.guarantorId ?? null }
    });
    return this.get(visit.id);
  }

  async update(actorId: string | undefined, id: string, input: UpdateVisitDto) {
    const visit = await this.get(id);

    // [F5 / AC-4] Visit tertutup = read-only; detail pengecualian koreksi DITAHAN.
    if (visit.endedAt) {
      throw new BadRequestException("Kunjungan sudah ditutup — perubahan tidak diizinkan (Fase 5 read-only)");
    }
    // [F5] `endedAt` TIDAK boleh ditulis lewat update (jalur pintas cek AC-1..3).
    if (input.endedAt !== undefined) {
      throw new BadRequestException("Gunakan PUT /visits/:id/end untuk menutup kunjungan (Fase 5)");
    }

    // [F1] Pindah-jalur Rajal↔IGD↔Ranap DITAHAN — tidak diizinkan di Fase 1.
    if (input.jalur !== undefined) {
      throw new BadRequestException("Pindah jalur belum didukung di Fase 1 — jalur bersifat tetap sejak pendaftaran");
    }

    if (input.patientId) {
      const patient = await this.prisma.patient.findUnique({ where: { id: input.patientId }, select: { id: true } });
      if (!patient) throw new NotFoundException("Patient not found");
    }
    if (input.doctorId) {
      const doctor = await this.prisma.doctor.findUnique({ where: { id: input.doctorId }, select: { id: true } });
      if (!doctor) throw new NotFoundException("Doctor not found");
    }
    if (input.appointmentId) {
      const appt = await this.prisma.appointment.findUnique({ where: { id: input.appointmentId }, select: { id: true } });
      if (!appt) throw new NotFoundException("Appointment not found");
    }
    // [F2] Koreksi penjamin hanya di pendaftaran; kasir mewarisi (tak boleh ganti — DITAHAN).
    await this.ensureGuarantor(input.guarantorId, visit.hospitalId);

    await this.prisma.visit.update({
      where: { id },
      data: {
        patientId: input.patientId,
        doctorId: input.doctorId,
        appointmentId: input.appointmentId,
        complaint: input.complaint,
        diagnosis: input.diagnosis,
        guarantorId: input.guarantorId
      }
    });
    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_UPDATE,
      entity: "Visit",
      entityId: id,
      metadata: { guarantorId: input.guarantorId ?? null }
    });
    return this.get(id);
  }

  /**
   * [F5] Tutup kunjungan. Semua cek (penanda Pulang/Discharge/Rujukan, tagihan
   * lunas/tertanggung, RME ADA) + audit berada di VisitClosureService — endpoint
   * `PUT /visits/:id/end` tidak berubah demi kompatibilitas klien.
   */
  async end(actorId: string | undefined, id: string) {
    return this.closure.end(actorId, id);
  }

  // ── [F1] Asesmen / Triage / Admisi minimum (isi klinis final DITAHAN) ──

  async upsertAssessment(actorId: string | undefined, visitId: string, input: { notes?: string }) {
    const visit = await this.get(visitId);
    if (visit.jalur !== VisitJalur.RAJAL && visit.jalur !== VisitJalur.IGD) {
      throw new BadRequestException("Asesmen tersedia untuk jalur RAJAL/IGD saja");
    }
    const record = await this.prisma.visitAssessment.upsert({
      where: { visitId },
      create: { visitId, notes: input.notes },
      update: { ...(input.notes !== undefined ? { notes: input.notes } : {}) }
    });
    await this.audit.create({
      actorId, action: AuditAction.MEDICAL_RECORD_UPDATE, entity: "VisitAssessment", entityId: record.id,
      description: "Asesmen minimum diperbarui"
    });
    return record;
  }

  async upsertTriage(
    actorId: string | undefined,
    visitId: string,
    input: { notes?: string; actionReferred?: boolean }
  ) {
    const visit = await this.get(visitId);
    if (visit.jalur !== VisitJalur.IGD) {
      throw new BadRequestException("Triage hanya untuk jalur IGD");
    }
    const record = await this.prisma.emergencyTriage.upsert({
      where: { visitId },
      create: {
        visitId,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.actionReferred !== undefined ? { actionReferred: input.actionReferred } : {})
      },
      update: {
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.actionReferred !== undefined ? { actionReferred: input.actionReferred } : {})
      }
    });
    await this.audit.create({
      actorId, action: AuditAction.MEDICAL_RECORD_UPDATE, entity: "EmergencyTriage", entityId: record.id,
      description: "Triage IGD minimum diperbarui"
    });
    return record;
  }

  async updateAdmission(
    actorId: string | undefined,
    visitId: string,
    input: { reason?: string; careReferred?: boolean }
  ) {
    const visit = await this.get(visitId);
    if (visit.jalur !== VisitJalur.RANAP) {
      throw new BadRequestException("Admisi Ranap hanya untuk jalur RANAP");
    }
    const record = await this.prisma.inpatientAdmission.update({
      where: { visitId },
      data: {
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.careReferred !== undefined ? { careReferred: input.careReferred } : {})
      }
    });
    await this.audit.create({
      actorId, action: AuditAction.MEDICAL_RECORD_UPDATE, entity: "InpatientAdmission", entityId: record.id,
      description: "Admisi Ranap minimum diperbarui"
    });
    return record;
  }
}

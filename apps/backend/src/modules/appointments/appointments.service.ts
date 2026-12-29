/**
 * @file appointments.service.ts
 * @path apps/backend/src/modules/appointments/appointments.service.ts
 * @description Service bisnis appointments: penjadwalan, status lifecycle, reschedule.
 *   UAT 28 Des 2026: tenant-scoped internal (F-03/L2), zona Asia/Jakarta eksplisit,
 *   scheduledDate & departmentId ikut diperbarui saat reschedule.
 *   SA-SIMRS-0034: janji sebagai sumber kebenaran alur janji → antrean → kunjungan
 *   (sinkronisasi atomik antrean WAITING saat buat, Visit RAJAL saat CHECKED_IN).
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { AppointmentStatus, AuditAction, Prisma, VisitJalur, type QueueStatus } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { toSkipTake } from "../../common/pagination/pagination";
import { jakartaDayKey, jakartaDayWindow, parseJakartaInstant } from "../../common/time/jakarta";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";
import { resolveDepartmentId, resolveDoctorDepartmentId } from "../doctors/doctor-department.util";
import { nextQueueNumber } from "../queues/queue-number.util";
import { createVisitRecord } from "../visits/visit-record.util";

import { CreateAppointmentDto } from "./dto/create-appointment.dto";
import { CreateMyAppointmentDto } from "./dto/create-my-appointment.dto";
import { ListAppointmentsDto } from "./dto/list-appointments.dto";
import { UpdateAppointmentDto } from "./dto/update-appointment.dto";

type AppointmentActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;
type LoadedAppointment = Awaited<ReturnType<AppointmentsService["get"]>>;

const APPOINTMENT_INCLUDE = {
  patient: { select: { id: true, mrn: true, name: true } },
  doctor: { select: { id: true, code: true, name: true, specialty: true, departmentId: true } },
  department: { select: { id: true, code: true, name: true } },
  visit: { select: { id: true } },
  queue: { select: { id: true, number: true, date: true, status: true } }
} satisfies Prisma.AppointmentInclude;

/** Mirror kanonis status resting appointment → antrean asal janji (SA §1). */
const QUEUE_MIRROR: Record<AppointmentStatus, QueueStatus> = {
  SCHEDULED: "WAITING",
  CHECKED_IN: "IN_PROGRESS",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "DONE",
  CANCELLED: "CANCEL"
};

const TERMINAL_MESSAGE = "Janji temu sudah selesai/dibatalkan dan tidak dapat diubah";
const IN_PROGRESS_DETERMINANT_MESSAGE =
  "Janji sedang berlangsung dan kunjungan sudah terbuat — pasien, dokter, departemen, dan jadwal tidak dapat diubah";

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  /** F-03: internal terikat RS sesi; ADMIN_SSO lintas RS. */
  private tenant(actor?: AppointmentActor): string | null {
    return requireTenantHospitalId(actor);
  }

  private async assertPatientInHospital(patientId: string, hospitalId: string): Promise<void> {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, hospitalId },
      select: { id: true }
    });
    if (!patient) throw new NotFoundException("Patient not found");
  }

  /**
   * [SA-SIMRS-0034 §4.2] Urutan periksa: helper dokter (404 lintas) →
   * departemen eksplisit ada-di-RS-sesi (404) → konsistensi eksplisit vs dokter (400).
   * Dokter departmentId=NULL tanpa jejak RS lain diikat ke departemen terpilih / UMUM.
   */
  private async resolveAppointmentDepartment(
    doctorDepartmentId: string | null,
    explicitDepartmentId: string | undefined,
    hospitalId: string
  ): Promise<string | null> {
    if (explicitDepartmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: explicitDepartmentId, hospitalId },
        select: { id: true }
      });
      if (!dept) throw new NotFoundException("Department not found");
      if (doctorDepartmentId && doctorDepartmentId !== dept.id) {
        throw new BadRequestException(
          "Departemen tidak sesuai dengan departemen dokter — pilih dokter di departemen terpilih atau kosongkan departemen"
        );
      }
      return dept.id;
    }
    return resolveDepartmentId(this.prisma, this.hospitalContext, undefined, doctorDepartmentId, hospitalId);
  }

  private async ensurePatientProfile(userId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { userId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient profile not found");
    return patient.id;
  }

  /** true = transisi no-op sukses tanpa tulis; false = perlu perubahan. */
  private assertTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
    if (from === AppointmentStatus.COMPLETED || from === AppointmentStatus.CANCELLED) {
      if (from === to) return true;
      throw new BadRequestException(TERMINAL_MESSAGE);
    }
    if (to === AppointmentStatus.SCHEDULED) {
      if (from === AppointmentStatus.SCHEDULED) return true;
      throw new BadRequestException(`Transisi status tidak diizinkan dari ${from} ke ${to}`);
    }
    return false;
  }

  /** [SA-SIMRS-0034 §3.3] Satu transaksi check-in; retry sekali pada balapan P2002. */
  private async runCheckIn(existing: LoadedAppointment, skipVisitCreation: boolean) {
    return this.prisma.$transaction(async (tx) => {
      let visit = await tx.visit.findUnique({
        where: { appointmentId: existing.id },
        select: { id: true }
      });
      let createdVisit = false;
      if (!visit && !skipVisitCreation) {
        const departmentId =
          existing.departmentId ??
          (await resolveDepartmentId(
            this.prisma,
            this.hospitalContext,
            undefined,
            existing.doctor?.departmentId ?? null,
            existing.hospitalId
          ));
        visit = await createVisitRecord(tx, {
          patientId: existing.patientId,
          doctorId: existing.doctorId,
          appointmentId: existing.id,
          jalur: VisitJalur.RAJAL,
          complaint: null,
          guarantorId: null,
          hospitalId: existing.hospitalId,
          departmentId
        });
        createdVisit = true;
      }
      if (!visit) {
        throw new ConflictException("Check-in bersamaan terdeteksi — muat ulang janji temu");
      }
      await tx.appointment.update({
        where: { id: existing.id },
        data: { status: AppointmentStatus.IN_PROGRESS }
      });
      await tx.queueEntry.updateMany({
        where: { appointmentId: existing.id },
        data: { status: QUEUE_MIRROR.IN_PROGRESS }
      });
      return { visitId: visit.id, createdVisit };
    });
  }

  async list(query: ListAppointmentsDto, actor?: AppointmentActor) {
    const tenant = this.tenant(actor);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.AppointmentWhereInput = {
      ...(tenant ? { hospitalId: tenant } : {}),
      ...(query.doctorId ? { doctorId: query.doctorId } : {})
    };
    if (query.date) {
      const { from, to } = jakartaDayWindow(query.date);
      where.scheduledAt = { gte: from, lt: to };
    }
    if (query.q) {
      where.OR = [
        { patient: { name: { contains: query.q, mode: "insensitive" } } },
        { doctor: { name: { contains: query.q, mode: "insensitive" } } }
      ];
    }

    const [total, data] = await Promise.all([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.findMany({ where, skip, take, orderBy: { scheduledAt: "desc" }, include: APPOINTMENT_INCLUDE })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async listMine(userId: string, query: ListAppointmentsDto) {
    const patientId = await this.ensurePatientProfile(userId);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.AppointmentWhereInput = query.q
      ? {
          patientId,
          OR: [
            { doctor: { name: { contains: query.q, mode: "insensitive" } } },
            { notes: { contains: query.q, mode: "insensitive" } }
          ]
        }
      : { patientId };

    const [total, data] = await Promise.all([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.findMany({ where, skip, take, orderBy: { scheduledAt: "desc" }, include: APPOINTMENT_INCLUDE })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async get(id: string, actor?: AppointmentActor) {
    const tenant = this.tenant(actor);
    const appt = await this.prisma.appointment.findFirst({
      where: { id, ...(tenant ? { hospitalId: tenant } : {}) },
      include: APPOINTMENT_INCLUDE
    });
    if (!appt) throw new NotFoundException("Appointment not found");
    return appt;
  }

  async createMine(userId: string, input: CreateMyAppointmentDto, actor?: AppointmentActor) {
    const patientId = await this.ensurePatientProfile(userId);
    return this.create(userId, { ...input, patientId }, ["PATIENT"], actor);
  }

  /** [SA-SIMRS-0034 §3.1] Appointment + QueueEntry WAITING dalam SATU transaksi. */
  async create(
    actorId: string | undefined,
    input: CreateAppointmentDto,
    actorRoles?: string[],
    actor?: AppointmentActor
  ) {
    if (actorRoles?.some((role) => role.toUpperCase() === "PATIENT")) {
      if (!actorId) throw new ForbiddenException("Authentication required");
      const ownPatientId = await this.ensurePatientProfile(actorId);
      if (input.patientId !== ownPatientId) {
        throw new ForbiddenException("Cannot create appointment for another patient");
      }
    }

    const tenant = this.tenant(actor);
    const hospitalId = tenant ?? this.hospitalContext.getDefaultHospitalId();
    // F-03 + helper bersama 0061: dokter berdepartemen RS lain / dept-NULL berjejak RS lain → 404.
    await this.assertPatientInHospital(input.patientId, hospitalId);
    const doctorDepartmentId = await resolveDoctorDepartmentId(this.prisma, input.doctorId, hospitalId);
    const departmentId = await this.resolveAppointmentDepartment(
      doctorDepartmentId,
      input.departmentId,
      hospitalId
    );
    const scheduledAt = parseJakartaInstant(input.scheduledAt, "scheduledAt");

    const { appt, queueEntry } = await this.prisma.$transaction(async (tx) => {
      const { number } = await nextQueueNumber(tx, hospitalId, scheduledAt);
      const created = await tx.appointment.create({
        data: {
          patientId: input.patientId,
          doctorId: input.doctorId,
          scheduledAt,
          scheduledDate: scheduledAt,
          notes: input.notes,
          hospitalId,
          departmentId
        }
      });
      const queue = await tx.queueEntry.create({
        data: {
          patientId: created.patientId,
          doctorId: created.doctorId,
          departmentId: created.departmentId,
          appointmentId: created.id,
          date: scheduledAt,
          number,
          status: "WAITING",
          hospitalId
        }
      });
      return { appt: created, queueEntry: queue };
    });

    await this.audit.create({
      actorId,
      action: AuditAction.APPOINTMENT_BOOK,
      entity: "Appointment",
      entityId: appt.id,
      metadata: {
        hospitalId,
        departmentId,
        scheduledAt: scheduledAt.toISOString(),
        queueEntryId: queueEntry.id,
        queueNumber: queueEntry.number
      }
    });
    return this.get(appt.id, actor);
  }

  /** [SA-SIMRS-0034 §3.2] Update + sinkronisasi antrean dalam SATU transaksi. */
  async update(actorId: string | undefined, id: string, input: UpdateAppointmentDto, actor?: AppointmentActor) {
    const existing = await this.get(id, actor);
    if (existing.status === AppointmentStatus.COMPLETED || existing.status === AppointmentStatus.CANCELLED) {
      throw new BadRequestException(TERMINAL_MESSAGE);
    }
    const hospitalId = existing.hospitalId;

    // D3: IN_PROGRESS + visit terbuat → penentu ditolak, notes saja boleh.
    const determinantChanged =
      (input.patientId !== undefined && input.patientId !== existing.patientId) ||
      (input.doctorId !== undefined && input.doctorId !== existing.doctorId) ||
      (input.scheduledAt !== undefined &&
        parseJakartaInstant(input.scheduledAt, "scheduledAt").getTime() !== existing.scheduledAt.getTime()) ||
      (input.departmentId !== undefined && input.departmentId !== existing.departmentId);
    if (existing.status === AppointmentStatus.IN_PROGRESS && existing.visit && determinantChanged) {
      throw new BadRequestException(IN_PROGRESS_DETERMINANT_MESSAGE);
    }

    const effectivePatientId = input.patientId ?? existing.patientId;
    if (input.patientId) await this.assertPatientInHospital(input.patientId, hospitalId);

    const effectiveDoctorId = input.doctorId ?? existing.doctorId;
    const doctorDepartmentId = input.doctorId
      ? await resolveDoctorDepartmentId(this.prisma, input.doctorId, hospitalId)
      : existing.doctor.departmentId;
    const effectiveDepartmentId =
      input.departmentId || input.doctorId
        ? await this.resolveAppointmentDepartment(doctorDepartmentId, input.departmentId, hospitalId)
        : undefined;

    const effectiveScheduledAt = input.scheduledAt
      ? parseJakartaInstant(input.scheduledAt, "scheduledAt")
      : existing.scheduledAt;
    const dayChanged = jakartaDayKey(existing.scheduledAt) !== jakartaDayKey(effectiveScheduledAt);

    const queueNumberAfter = await this.prisma.$transaction(async (tx) => {
      // Nomor hari tujuan diambil SEBELUM memindahkan baris antrean (SA §3.2 langkah 4).
      const nextNumber = dayChanged
        ? (await nextQueueNumber(tx, hospitalId, effectiveScheduledAt)).number
        : undefined;
      await tx.appointment.update({
        where: { id },
        data: {
          patientId: effectivePatientId,
          doctorId: effectiveDoctorId,
          scheduledAt: effectiveScheduledAt,
          scheduledDate: effectiveScheduledAt,
          ...(effectiveDepartmentId !== undefined ? { departmentId: effectiveDepartmentId } : {}),
          notes: input.notes
        }
      });
      await tx.queueEntry.updateMany({
        where: { appointmentId: id },
        data: {
          patientId: effectivePatientId,
          doctorId: effectiveDoctorId,
          ...(effectiveDepartmentId !== undefined ? { departmentId: effectiveDepartmentId } : {}),
          date: effectiveScheduledAt,
          ...(nextNumber !== undefined ? { number: nextNumber } : {})
        }
      });
      return nextNumber;
    });

    await this.audit.create({
      actorId,
      action: AuditAction.APPOINTMENT_RESCHEDULE,
      entity: "Appointment",
      entityId: id,
      // Tanpa PHI pasien — hanya id/jadwal/departemen.
      metadata: {
        hospitalId,
        fromScheduledAt: existing.scheduledAt.toISOString(),
        toScheduledAt: effectiveScheduledAt.toISOString(),
        fromDoctorId: existing.doctorId,
        toDoctorId: input.doctorId ?? null,
        toDepartmentId: effectiveDepartmentId ?? null,
        queueDayChanged: dayChanged,
        ...(queueNumberAfter !== undefined ? { queueNumberAfter } : {})
      }
    });
    return this.get(id, actor);
  }

  /** [SA-SIMRS-0034 §1.2/§3.3/§3.4] Mesin transisi + mirror antrean + check-in atomik. */
  async setStatus(actorId: string | undefined, id: string, status: AppointmentStatus, actor?: AppointmentActor) {
    const existing = await this.get(id, actor);
    if (this.assertTransition(existing.status, status)) return existing;
    const queueId = existing.queue?.id ?? null;
    const effectiveStatus = status === AppointmentStatus.CHECKED_IN ? AppointmentStatus.IN_PROGRESS : status;
    let auditMetadata: Record<string, unknown>;

    if (status === AppointmentStatus.CHECKED_IN) {
      let result: { visitId: string; createdVisit: boolean };
      try {
        result = await this.runCheckIn(existing, false);
      } catch (err: unknown) {
        // Balapan dua klik: unique Visit.appointmentId (P2002) → rollback tx kalah,
        // retry sekali sebagai jalur baca-idempoten → tepat 1 Visit (A6).
        if ((err as { code?: unknown } | null)?.code !== "P2002") throw err;
        result = await this.runCheckIn(existing, true);
      }
      auditMetadata = {
        status: AppointmentStatus.IN_PROGRESS,
        triggeredBy: "CHECKED_IN",
        visitId: result.visitId,
        queueId,
        checkedInBy: actorId ?? null
      };
      if (result.createdVisit) {
        await this.audit.create({
          actorId,
          action: AuditAction.MEDICAL_RECORD_UPDATE,
          entity: "Visit",
          entityId: result.visitId,
          description: "Visit otomatis dibuat dari check-in janji temu",
          metadata: {
            jalur: "RAJAL",
            appointmentId: id,
            hospitalId: existing.hospitalId,
            source: "APPOINTMENT_CHECK_IN",
            checkedInBy: actorId ?? null
          }
        });
      }
    } else {
      const mirror = QUEUE_MIRROR[effectiveStatus];
      await this.prisma.$transaction(async (tx) => {
        await tx.appointment.update({ where: { id }, data: { status: effectiveStatus } });
        await tx.queueEntry.updateMany({ where: { appointmentId: id }, data: { status: mirror } });
      });
      auditMetadata = {
        status: effectiveStatus,
        ...(queueId ? { queueId, queueStatusAfter: mirror } : {})
      };
    }

    await this.audit.create({
      actorId,
      action: "status",
      entity: "Appointment",
      entityId: id,
      metadata: auditMetadata
    });
    return this.get(id, actor);
  }

  /** [SA-SIMRS-0034 §1.6] Janji ber-antrean/visit tidak bisa dihapus (409; Restrict = backstop DB). */
  async remove(actorId: string | undefined, id: string, actor?: AppointmentActor) {
    await this.get(id, actor);
    const [queue, visit] = await Promise.all([
      this.prisma.queueEntry.findFirst({ where: { appointmentId: id }, select: { id: true } }),
      this.prisma.visit.findFirst({ where: { appointmentId: id }, select: { id: true } })
    ]);
    if (queue || visit) {
      throw new ConflictException(
        "Janji memiliki antrean/kunjungan dan tidak dapat dihapus — batalkan janji sebagai gantinya"
      );
    }
    await this.prisma.appointment.delete({ where: { id } });
    await this.audit.create({ actorId, action: AuditAction.APPOINTMENT_CANCEL, entity: "Appointment", entityId: id });
    return { id };
  }
}

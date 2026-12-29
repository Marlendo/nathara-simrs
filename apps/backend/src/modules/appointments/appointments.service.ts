/**
 * @file appointments.service.ts
 * @path apps/backend/src/modules/appointments/appointments.service.ts
 * @description Service bisnis appointments: penjadwalan, status lifecycle, reschedule.
 *   UAT 28 Des 2026: tenant-scoped internal (F-03/L2), zona Asia/Jakarta eksplisit,
 *   scheduledDate & departmentId ikut diperbarui saat reschedule.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AppointmentStatus, AuditAction, Prisma } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { toSkipTake } from "../../common/pagination/pagination";
import { jakartaDayWindow, parseJakartaInstant } from "../../common/time/jakarta";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";

import { CreateAppointmentDto } from "./dto/create-appointment.dto";
import { CreateMyAppointmentDto } from "./dto/create-my-appointment.dto";
import { ListAppointmentsDto } from "./dto/list-appointments.dto";
import { UpdateAppointmentDto } from "./dto/update-appointment.dto";

type AppointmentActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;

const APPOINTMENT_INCLUDE = {
  patient: { select: { id: true, mrn: true, name: true } },
  doctor: { select: { id: true, code: true, name: true, specialty: true, departmentId: true } },
  visit: { select: { id: true } }
} satisfies Prisma.AppointmentInclude;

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

  /** Dokter master global → RS-nya ditentukan oleh `doctor.department.hospitalId`. */
  private async assertDoctorInHospital(doctorId: string, hospitalId: string): Promise<string | null> {
    const doctor = await this.prisma.doctor.findFirst({
      where: { id: doctorId, department: { hospitalId } },
      select: { id: true, departmentId: true }
    });
    if (!doctor) throw new NotFoundException("Doctor not found");
    return doctor.departmentId;
  }

  /** Departemen turunan dokter wajib satu RS; fallback departemen UMUM pada RS itu. */
  private async resolveDepartmentId(doctorDepartmentId: string | null, hospitalId: string): Promise<string | null> {
    if (doctorDepartmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: doctorDepartmentId, hospitalId },
        select: { id: true }
      });
      if (!dept) throw new NotFoundException("Department not found");
      return dept.id;
    }
    const umum = await this.prisma.department.findFirst({
      where: { hospitalId, code: "UMUM" },
      select: { id: true }
    });
    return umum?.id ?? null;
  }

  private async ensurePatientProfile(userId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { userId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient profile not found");
    return patient.id;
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
    // L2 + F-03: kedua relasi wajib milik RS yang sama dengan janji.
    await this.assertPatientInHospital(input.patientId, hospitalId);
    const doctorDepartmentId = await this.assertDoctorInHospital(input.doctorId, hospitalId);
    const departmentId = await this.resolveDepartmentId(doctorDepartmentId, hospitalId);
    const scheduledAt = parseJakartaInstant(input.scheduledAt, "scheduledAt");

    const appt = await this.prisma.appointment.create({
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
    await this.audit.create({
      actorId,
      action: AuditAction.APPOINTMENT_BOOK,
      entity: "Appointment",
      entityId: appt.id,
      metadata: { hospitalId, departmentId, scheduledAt: scheduledAt.toISOString() }
    });
    return this.get(appt.id, actor);
  }

  async update(actorId: string | undefined, id: string, input: UpdateAppointmentDto, actor?: AppointmentActor) {
    const existing = await this.get(id, actor);
    if (existing.status === AppointmentStatus.COMPLETED || existing.status === AppointmentStatus.CANCELLED) {
      throw new BadRequestException("Janji temu sudah selesai/dibatalkan dan tidak dapat diubah");
    }
    const hospitalId = existing.hospitalId;

    if (input.patientId) await this.assertPatientInHospital(input.patientId, hospitalId);
    if (input.doctorId) await this.assertDoctorInHospital(input.doctorId, hospitalId);

    let scheduledAt: Date | undefined;
    if (input.scheduledAt) scheduledAt = parseJakartaInstant(input.scheduledAt, "scheduledAt");

    let departmentId: string | undefined;
    if (input.doctorId) {
      const doctor = await this.prisma.doctor.findUnique({
        where: { id: input.doctorId },
        select: { departmentId: true }
      });
      departmentId = (await this.resolveDepartmentId(doctor?.departmentId ?? null, hospitalId)) ?? undefined;
    }

    await this.prisma.appointment.update({
      where: { id },
      data: {
        patientId: input.patientId,
        doctorId: input.doctorId,
        scheduledAt,
        ...(scheduledAt ? { scheduledDate: scheduledAt } : {}),
        ...(input.doctorId ? { departmentId } : {}),
        notes: input.notes
      }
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
        toScheduledAt: scheduledAt?.toISOString() ?? null,
        fromDoctorId: existing.doctorId,
        toDoctorId: input.doctorId ?? null,
        toDepartmentId: departmentId ?? null
      }
    });
    return this.get(id, actor);
  }

  async setStatus(actorId: string | undefined, id: string, status: AppointmentStatus, actor?: AppointmentActor) {
    await this.get(id, actor);
    await this.prisma.appointment.update({ where: { id }, data: { status } });
    await this.audit.create({
      actorId,
      action: "status",
      entity: "Appointment",
      entityId: id,
      metadata: { status }
    });
    return this.get(id, actor);
  }

  async remove(actorId: string | undefined, id: string, actor?: AppointmentActor) {
    await this.get(id, actor);
    await this.prisma.appointment.delete({ where: { id } });
    await this.audit.create({ actorId, action: AuditAction.APPOINTMENT_CANCEL, entity: "Appointment", entityId: id });
    return { id };
  }
}

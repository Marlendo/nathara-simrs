/**
 * @file queues.service.ts
 * @path apps/backend/src/modules/queues/queues.service.ts
 * @description Service bisnis queues: antrian poli, hari kalender Asia/Jakarta,
 *   nomor unik per RS per hari-Jakarta (advisory lock), tenant-scoped internal (F-02).
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, Prisma, type QueueStatus } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { PaginationQueryDto, toSkipTake } from "../../common/pagination/pagination";
import {
  hasExplicitTimezoneOffset,
  isDateOnly,
  jakartaDayWindow,
  jakartaWindowForInstant,
  parseQueueDate
} from "../../common/time/jakarta";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";

import { CreateQueueEntryDto } from "./dto/create-queue-entry.dto";

type QueueActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;

const QUEUE_INCLUDE = {
  patient: { select: { id: true, mrn: true, name: true } },
  doctor: { select: { id: true, code: true, name: true, specialty: true } },
  department: { select: { id: true, code: true, name: true } }
} satisfies Prisma.QueueEntryInclude;

@Injectable()
export class QueuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  /** F-02: internal terikat RS sesi; ADMIN_SSO lintas RS. */
  private tenant(actor?: QueueActor): string | null {
    return requireTenantHospitalId(actor);
  }

  private resolveDashboardWindow(dateIso?: string) {
    if (!dateIso) return jakartaWindowForInstant(new Date());
    if (isDateOnly(dateIso)) return jakartaDayWindow(dateIso);
    if (hasExplicitTimezoneOffset(dateIso)) {
      const instant = new Date(dateIso);
      if (Number.isNaN(instant.getTime())) throw new BadRequestException("Invalid date parameter");
      return jakartaWindowForInstant(instant);
    }
    throw new BadRequestException("Invalid date parameter");
  }

  async list(query: PaginationQueryDto, actor?: QueueActor) {
    const tenant = this.tenant(actor);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.QueueEntryWhereInput = {
      ...(tenant ? { hospitalId: tenant } : {}),
      ...(query.q
        ? {
            OR: [
              { patient: { name: { contains: query.q, mode: "insensitive" as const } } },
              { patient: { mrn: { contains: query.q, mode: "insensitive" as const } } },
              { doctor: { name: { contains: query.q, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const [total, data] = await Promise.all([
      this.prisma.queueEntry.count({ where }),
      this.prisma.queueEntry.findMany({
        where,
        skip,
        take,
        orderBy: [{ date: "desc" }, { number: "desc" }],
        include: QUEUE_INCLUDE
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async dashboard(dateIso?: string, actor?: QueueActor) {
    const tenant = this.tenant(actor);
    const { from, to } = this.resolveDashboardWindow(dateIso);
    return this.prisma.queueEntry.findMany({
      where: { ...(tenant ? { hospitalId: tenant } : {}), date: { gte: from, lt: to } },
      orderBy: [{ number: "asc" }],
      include: QUEUE_INCLUDE
    });
  }

  async get(id: string, actor?: QueueActor) {
    const tenant = this.tenant(actor);
    const entry = await this.prisma.queueEntry.findFirst({
      where: { id, ...(tenant ? { hospitalId: tenant } : {}) },
      include: QUEUE_INCLUDE
    });
    if (!entry) throw new NotFoundException("Queue entry not found");
    return entry;
  }

  private async resolveDepartmentId(
    inputDepartmentId: string | undefined,
    doctorDepartmentId: string | null,
    hospitalId: string
  ): Promise<string | null> {
    if (inputDepartmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: inputDepartmentId, hospitalId },
        select: { id: true }
      });
      if (!dept) throw new NotFoundException("Department not found");
      return dept.id;
    }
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
    return umum?.id ?? this.hospitalContext.getDefaultDepartmentId();
  }

  /**
   * F-02 + perbaikan "Doctor not found" (bug 2026-12-29):
   * - Dokter dengan departmentId terisi WAJIB departemennya milik RS sesi → 404 bila beda RS.
   * - Dokter tanpa departmentId (dibuat via POST /doctors tanpa departemen, sehingga tidak
   *   memiliki hospitalId pada tabel Doctor) dicek terhadap jejak RS historis
   *   (Appointment/QueueEntry/Visit): bila pernah terikat RS lain → 404.
   *   Bila tidak pernah terikat RS mana pun, dokter belum memiliki afiliasi RS dan diikat
   *   eksplisit ke RS sesi melalui departemen RS sesi pada QueueEntry yang dibuat.
   */
  private async resolveDoctorDepartmentId(doctorId: string, hospitalId: string): Promise<string | null> {
    const doctor = await this.prisma.doctor.findFirst({
      where: { id: doctorId },
      select: { id: true, departmentId: true }
    });
    if (!doctor) throw new NotFoundException("Doctor not found");

    const CROSS_HOSPITAL_DOCTOR_MESSAGE =
      "Doctor not found in current hospital — dokter dari RS lain tidak dapat digunakan";

    if (doctor.departmentId) {
      const dept = await this.prisma.department.findFirst({
        where: { id: doctor.departmentId, hospitalId },
        select: { id: true }
      });
      if (!dept) throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
      return doctor.departmentId;
    }

    const [crossAppointment, crossQueue, crossVisit] = await Promise.all([
      this.prisma.appointment.findFirst({
        where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
        select: { id: true }
      }),
      this.prisma.queueEntry.findFirst({
        where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
        select: { id: true }
      }),
      this.prisma.visit.findFirst({
        where: { doctorId: doctor.id, hospitalId: { not: hospitalId } },
        select: { id: true }
      })
    ]);
    if (crossAppointment || crossQueue || crossVisit) {
      throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
    }
    return null;
  }

  async create(actorId: string | undefined, input: CreateQueueEntryDto, actor?: QueueActor) {
    const tenant = this.tenant(actor);
    const hospitalId = tenant ?? this.hospitalContext.getDefaultHospitalId();

    // F-02: ketiga relasi wajib satu RS dengan sesi → 404 bila beda RS.
    const patient = await this.prisma.patient.findFirst({
      where: { id: input.patientId, hospitalId },
      select: { id: true }
    });
    if (!patient) throw new NotFoundException("Patient not found");

    const doctorDepartmentId = input.doctorId
      ? await this.resolveDoctorDepartmentId(input.doctorId, hospitalId)
      : null;

    const departmentId = await this.resolveDepartmentId(input.departmentId, doctorDepartmentId, hospitalId);
    const date = parseQueueDate(input.date);
    const { dayKey, from, to } = jakartaWindowForInstant(date);
    // Lock key DAN aggregate sama-sama memakai hospitalId (F-02).
    const lockKey = `queue:${hospitalId}:${dayKey}`;

    const entry = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const agg = await tx.queueEntry.aggregate({
        where: { hospitalId, date: { gte: from, lt: to } },
        _max: { number: true }
      });
      const nextNumber = (agg._max.number ?? 0) + 1;
      return tx.queueEntry.create({
        data: {
          patientId: input.patientId,
          doctorId: input.doctorId,
          departmentId,
          date,
          number: nextNumber,
          status: "WAITING",
          hospitalId
        }
      });
    });

    await this.audit.create({
      actorId,
      action: AuditAction.OTHER,
      entity: "QueueEntry",
      entityId: entry.id,
      metadata: { number: entry.number, date: entry.date.toISOString(), hospitalId, dayKey }
    });
    return this.get(entry.id, actor);
  }

  async setStatus(actorId: string | undefined, id: string, status: QueueStatus, actor?: QueueActor) {
    await this.get(id, actor);
    await this.prisma.queueEntry.update({ where: { id }, data: { status } });
    await this.audit.create({
      actorId,
      action: "status",
      entity: "QueueEntry",
      entityId: id,
      metadata: { status }
    });
    return this.get(id, actor);
  }
}

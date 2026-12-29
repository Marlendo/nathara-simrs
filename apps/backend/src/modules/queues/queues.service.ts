/**
 * @file queues.service.ts
 * @path apps/backend/src/modules/queues/queues.service.ts
 * @description Service bisnis queues: antrian poli, hari kalender Asia/Jakarta,
 *   nomor unik per RS per hari-Jakarta (advisory lock), tenant-scoped internal (F-02).
 */

import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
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
import { resolveDepartmentId, resolveDoctorDepartmentId } from "../doctors/doctor-department.util";

import { CreateQueueEntryDto } from "./dto/create-queue-entry.dto";
import { nextQueueNumber } from "./queue-number.util";

type QueueActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;

const QUEUE_INCLUDE = {
  patient: { select: { id: true, mrn: true, name: true } },
  doctor: { select: { id: true, code: true, name: true, specialty: true } },
  department: { select: { id: true, code: true, name: true } },
  appointment: { select: { id: true, status: true, scheduledAt: true } }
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
      ? await resolveDoctorDepartmentId(this.prisma, input.doctorId, hospitalId)
      : null;

    const departmentId = await resolveDepartmentId(
      this.prisma,
      this.hospitalContext,
      input.departmentId,
      doctorDepartmentId,
      hospitalId
    );
    const date = parseQueueDate(input.date);
    const dayKey = jakartaWindowForInstant(date).dayKey;

    const entry = await this.prisma.$transaction(async (tx) => {
      const { number } = await nextQueueNumber(tx, hospitalId, date);
      return tx.queueEntry.create({
        data: {
          patientId: input.patientId,
          doctorId: input.doctorId,
          departmentId,
          date,
          number,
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

  /**
   * [SA-SIMRS-0034 §3.5] Antrean asal janji terkunci: tenant dicek LEBIH DULU
   * (`this.get` → 404 lintas RS), baru kunci asal-janji → 409.
   * CATATAN: setiap endpoint mutasi QueueEntry yang ditambahkan kelak WAJIB
   * memasang guard `appointmentId != null` yang sama sebelum menulis.
   */
  async setStatus(actorId: string | undefined, id: string, status: QueueStatus, actor?: QueueActor) {
    const entry = await this.get(id, actor);
    if (entry.appointmentId != null) {
      await this.audit.create({
        actorId,
        action: "status",
        entity: "QueueEntry",
        entityId: id,
        metadata: { reason: "APPOINTMENT_LINKED", attemptedStatus: status }
      });
      throw new ConflictException("Antrean berasal dari janji temu — ubah lewat Janji Temu");
    }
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

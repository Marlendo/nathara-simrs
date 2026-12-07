/**
 * @file clinical-orders.service.ts
 * @path apps/backend/src/modules/clinical-orders/clinical-orders.service.ts
 * @description [F3 / AC-1..4] Satu mekanisme order: Lab · Radio · Konsultasi · Tindakan.
 * - Lab/Radio memanggil service lama (tabel DIPERTAHANKAN, tanpa duplikasi logika/result).
 * - Konsultasi = permintaan→jawaban (2 status) + dokter spesialis.
 * - Tindakan = katalog minimal + eksekusi per visit; Tindakan IGD pakai jalur yang SAMA.
 * - Jalur asal (Rajal/IGD/Ranap) dibaca dari Visit.jalur — bukan field baru.
 * DITAHAN (roadmap Fase 3): urutan 6→7, opsionalitas tahap 5–8, tarif, validator hasil,
 * field klinis final. NOL perubahan auth/guard, NOL seed demo, NOL hapus tabel lama.
 */

import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import {
  AuditAction,
  ClinicalOrderStatus,
  ClinicalOrderType,
  ConsultationStatus,
  LabOrderStatus,
  Prisma,
  RadiologyOrderStatus,
  VisitJalur
} from "@prisma/client";

import { toSkipTake } from "../../common/pagination/pagination";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { LaboratoryService } from "../laboratory/laboratory.service";
import { RadiologyService } from "../radiology/radiology.service";
import { assertVisitOpen } from "../visit-closure/visit-open.util";

import {
  CreateClinicalOrderDto,
  CreateMedicalActionCatalogDto,
  ListClinicalOrdersDto,
  RespondConsultationDto,
  SetClinicalOrderStatusDto
} from "./dto/clinical-order.dto";

export type F3Actor = { sub: string; localUserId?: string };

const ORDER_INCLUDE = {
  visit: {
    select: {
      id: true,
      jalur: true,
      startedAt: true,
      endedAt: true,
      patient: { select: { id: true, mrn: true, name: true } },
      doctor: { select: { id: true, code: true, name: true } },
      guarantor: { select: { id: true, code: true, name: true } }
    }
  },
  doctor: { select: { id: true, code: true, name: true, specialty: true } },
  laboratoryOrder: { include: { results: { orderBy: { resultedAt: "desc" as const } } } },
  radiologyOrder: { include: { results: { orderBy: { resultedAt: "desc" as const } } } },
  consultation: { include: { specialist: { select: { id: true, code: true, name: true, specialization: true } } } },
  medicalActionExecution: { include: { action: true, doctor: { select: { id: true, code: true, name: true } } } }
} satisfies Prisma.ClinicalOrderInclude;

@Injectable()
export class ClinicalOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService,
    private readonly laboratory: LaboratoryService,
    private readonly radiology: RadiologyService
  ) {}

  private newOrderNumber(): string {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return `ORD-${day}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  /** [F1 AC-3/4] Prasyarat jalur sudah diputus di Fase 1 — bukan aturan klinis baru. */
  private async ensureJalurPrasyarat(visitId: string, jalur: VisitJalur) {
    if (jalur === VisitJalur.IGD) {
      const triage = await this.prisma.emergencyTriage.findUnique({
        where: { visitId },
        select: { id: true }
      });
      if (!triage) throw new BadRequestException("Visit IGD wajib memiliki Triage sebelum order (F1 AC-3)");
    }
    if (jalur === VisitJalur.RANAP) {
      const [admission, occupancy] = await Promise.all([
        this.prisma.inpatientAdmission.findUnique({ where: { visitId }, select: { id: true } }),
        this.prisma.bedOccupancy.findFirst({ where: { visitId, endedAt: null }, select: { id: true } })
      ]);
      if (!admission) throw new BadRequestException("Visit Ranap wajib memiliki Admisi sebelum order (F1 AC-4)");
      if (!occupancy) throw new BadRequestException("Visit Ranap wajib ditempatkan di bed sebelum order (F1 AC-4)");
    }
  }

  async list(query: ListClinicalOrdersDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.ClinicalOrderWhereInput = {};
    if (query.visitId) where.visitId = query.visitId;
    if (query.type) where.type = query.type;
    if (query.jalur) where.visit = { jalur: query.jalur };
    if (query.q) {
      where.OR = [
        { number: { contains: query.q, mode: "insensitive" } },
        { notes: { contains: query.q, mode: "insensitive" } },
        { visit: { patient: { name: { contains: query.q, mode: "insensitive" } } } },
        { doctor: { name: { contains: query.q, mode: "insensitive" } } }
      ];
    }

    const [total, data] = await Promise.all([
      this.prisma.clinicalOrder.count({ where }),
      this.prisma.clinicalOrder.findMany({
        where,
        skip,
        take,
        orderBy: { orderedAt: "desc" },
        include: ORDER_INCLUDE
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async get(id: string) {
    const order = await this.prisma.clinicalOrder.findUnique({
      where: { id },
      include: ORDER_INCLUDE
    });
    if (!order) throw new NotFoundException("Order tidak ditemukan");
    return order;
  }

  async create(actor: F3Actor, input: CreateClinicalOrderDto) {
    const visit = await this.prisma.visit.findUnique({
      where: { id: input.visitId },
      select: { id: true, jalur: true, hospitalId: true }
    });
    if (!visit) throw new NotFoundException("Visit tidak ditemukan");
    // [F5 / AC-4] Kunjungan tertutup menolak order baru (hook read-only, tanpa ubah logika klinis).
    await assertVisitOpen(this.prisma, visit.id);
    const doctor = await this.prisma.doctor.findUnique({
      where: { id: input.doctorId },
      select: { id: true }
    });
    if (!doctor) throw new NotFoundException("Dokter peminta tidak ditemukan");
    await this.ensureJalurPrasyarat(visit.id, visit.jalur);

    const base = {
      number: this.newOrderNumber(),
      type: input.type,
      visitId: visit.id,
      doctorId: input.doctorId,
      notes: input.notes
    };

    if (input.type === ClinicalOrderType.LABORATORY) {
      if (!input.testType?.trim()) throw new BadRequestException("testType wajib untuk order LABORATORY");
      const legacy = await this.laboratory.create(actor.localUserId, {
        visitId: visit.id,
        doctorId: input.doctorId,
        testType: input.testType.trim(),
        ...(input.notes ? { notes: input.notes } : {})
      });
      return this.persist(actor, { ...base, laboratoryOrderId: legacy.id }, AuditAction.CLINICAL_ORDER_CREATE);
    }

    if (input.type === ClinicalOrderType.RADIOLOGY) {
      if (!input.examType?.trim()) throw new BadRequestException("examType wajib untuk order RADIOLOGY");
      const legacy = await this.radiology.create(actor.localUserId, {
        visitId: visit.id,
        doctorId: input.doctorId,
        examType: input.examType.trim(),
        ...(input.notes ? { notes: input.notes } : {})
      });
      return this.persist(actor, { ...base, radiologyOrderId: legacy.id }, AuditAction.CLINICAL_ORDER_CREATE);
    }

    if (input.type === ClinicalOrderType.CONSULTATION) {
      if (input.specialistId) {
        const specialist = await this.prisma.doctor.findUnique({
          where: { id: input.specialistId },
          select: { id: true }
        });
        if (!specialist) throw new NotFoundException("Dokter spesialis tidak ditemukan");
      }
      const order = await this.persist(actor, base, AuditAction.CONSULTATION_REQUEST);
      await this.prisma.consultation.create({
        data: {
          clinicalOrderId: order.id,
          visitId: visit.id,
          specialistId: input.specialistId,
          requestNotes: input.requestNotes ?? input.notes,
          status: ConsultationStatus.REQUESTED
        }
      });
      return this.get(order.id);
    }

    if (input.type === ClinicalOrderType.MEDICAL_ACTION) {
      if (!input.actionId) throw new BadRequestException("actionId wajib untuk order MEDICAL_ACTION");
      const action = await this.prisma.medicalActionCatalog.findUnique({
        where: { id: input.actionId },
        select: { id: true, hospitalId: true, isActive: true }
      });
      if (!action) throw new NotFoundException("Tindakan tidak ditemukan di katalog");
      if (!action.isActive) throw new BadRequestException("Tindakan tidak aktif di katalog");
      if (action.hospitalId !== visit.hospitalId) {
        throw new BadRequestException("Tindakan bukan milik rumah sakit kunjungan");
      }
      const executorId = input.executorId ?? input.doctorId;
      const executor = await this.prisma.doctor.findUnique({ where: { id: executorId }, select: { id: true } });
      if (!executor) throw new NotFoundException("Dokter pelaksana tindakan tidak ditemukan");

      const order = await this.persist(actor, base, AuditAction.MEDICAL_ACTION_EXECUTE);
      await this.prisma.medicalActionExecution.create({
        data: {
          clinicalOrderId: order.id,
          visitId: visit.id,
          actionId: action.id,
          doctorId: executorId,
          notes: input.notes
        }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.MEDICAL_ACTION_EXECUTE,
        entity: "MedicalActionExecution",
        entityId: order.id,
        description: "Tindakan medis dieksekusi via order bersama (berlaku juga untuk IGD)",
        metadata: { actorSub: actor.sub, visitId: visit.id, actionId: action.id, jalur: visit.jalur }
      });
      return this.get(order.id);
    }

    throw new BadRequestException("Tipe order tidak dikenal");
  }

  private async persist(
    actor: F3Actor,
    data: Prisma.ClinicalOrderUncheckedCreateInput,
    action: AuditAction
  ) {
    const order = await this.prisma.clinicalOrder.create({ data });
    await this.audit.create({
      actorId: actor.localUserId,
      action,
      entity: "ClinicalOrder",
      entityId: order.id,
      description: "Order bersama dibuat",
      metadata: { actorSub: actor.sub, number: order.number, type: order.type, visitId: order.visitId }
    });
    return order;
  }

  async setStatus(actor: F3Actor, id: string, dto: SetClinicalOrderStatusDto) {
    const order = await this.get(id);
    if (order.type === ClinicalOrderType.CONSULTATION) {
      if (dto.status !== ClinicalOrderStatus.PENDING && dto.status !== ClinicalOrderStatus.COMPLETED) {
        throw new BadRequestException("Konsultasi hanya memiliki 2 status: REQUESTED / RESPONDED");
      }
      if (dto.status === ClinicalOrderStatus.COMPLETED) {
        throw new BadRequestException("Jawab konsultasi via POST /orders/:id/consultation/response");
      }
      if (
        dto.status === ClinicalOrderStatus.PENDING &&
        order.consultation?.status === ConsultationStatus.RESPONDED
      ) {
        throw new ConflictException("Konsultasi yang sudah dijawab tidak bisa dikembalikan ke REQUESTED");
      }
    }

    await this.prisma.clinicalOrder.update({
      where: { id },
      data: { status: dto.status }
    });

    // Cermin status ke tabel lama — pola status sengaja identik, tanpa ubah logika hasil.
    if (order.type === ClinicalOrderType.LABORATORY && order.laboratoryOrderId) {
      await this.prisma.laboratoryOrder.update({
        where: { id: order.laboratoryOrderId },
        data: { status: dto.status as unknown as LabOrderStatus }
      });
    }
    if (order.type === ClinicalOrderType.RADIOLOGY && order.radiologyOrderId) {
      await this.prisma.radiologyOrder.update({
        where: { id: order.radiologyOrderId },
        data: { status: dto.status as unknown as RadiologyOrderStatus }
      });
    }
    if (order.type === ClinicalOrderType.CONSULTATION && order.consultation) {
      await this.prisma.consultation.update({
        where: { id: order.consultation.id },
        data: { status: dto.status === ClinicalOrderStatus.COMPLETED ? ConsultationStatus.RESPONDED : ConsultationStatus.REQUESTED }
      });
    }

    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.CLINICAL_ORDER_STATUS,
      entity: "ClinicalOrder",
      entityId: id,
      description: "Status order bersama diperbarui",
      metadata: { actorSub: actor.sub, status: dto.status, type: order.type }
    });
    return this.get(id);
  }

  async respondConsultation(actor: F3Actor, id: string, dto: RespondConsultationDto) {
    const order = await this.get(id);
    if (order.type !== ClinicalOrderType.CONSULTATION || !order.consultation) {
      throw new BadRequestException("Order ini bukan Konsultasi");
    }
    if (order.consultation.status === ConsultationStatus.RESPONDED) {
      throw new ConflictException("Konsultasi sudah dijawab");
    }
    const specialistId = dto.specialistId ?? order.consultation.specialistId;
    if (!specialistId) throw new BadRequestException("specialistId wajib tercatat sebelum menjawab");
    const specialist = await this.prisma.doctor.findUnique({
      where: { id: specialistId },
      select: { id: true }
    });
    if (!specialist) throw new NotFoundException("Dokter spesialis tidak ditemukan");

    await this.prisma.consultation.update({
      where: { id: order.consultation.id },
      data: {
        status: ConsultationStatus.RESPONDED,
        response: dto.response,
        specialistId,
        respondedAt: new Date()
      }
    });
    await this.prisma.clinicalOrder.update({
      where: { id },
      data: { status: ClinicalOrderStatus.COMPLETED }
    });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.CONSULTATION_RESPOND,
      entity: "Consultation",
      entityId: order.consultation.id,
      description: "Jawaban konsultasi spesialis tercatat",
      metadata: { actorSub: actor.sub, orderId: id, specialistId }
    });
    return this.get(id);
  }

  async listMedicalActions(hospitalId?: string) {
    const where: Prisma.MedicalActionCatalogWhereInput = {
      hospitalId: hospitalId ?? this.hospitalContext.getDefaultHospitalId()
    };
    return this.prisma.medicalActionCatalog.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { code: "asc" }]
    });
  }

  async createMedicalAction(actor: F3Actor, input: CreateMedicalActionCatalogDto) {
    const hospitalId = input.hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
    if (!hospital) throw new NotFoundException("Hospital tidak ditemukan");
    try {
      const action = await this.prisma.medicalActionCatalog.create({
        data: {
          code: input.code.trim(),
          name: input.name.trim(),
          description: input.description,
          hospitalId,
          isActive: input.isActive ?? true
        }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.OTHER,
        entity: "MedicalActionCatalog",
        entityId: action.id,
        description: "Tindakan medis ditambahkan ke katalog (tarif DITAHAN)",
        metadata: { actorSub: actor.sub, code: action.code }
      });
      return action;
    } catch (error) {
      this.ensureUniqueCode(error);
      throw error;
    }
  }

  async setMedicalActionActive(actor: F3Actor, id: string, isActive: boolean) {
    const action = await this.prisma.medicalActionCatalog.findUnique({ where: { id }, select: { id: true } });
    if (!action) throw new NotFoundException("Tindakan tidak ditemukan di katalog");
    const updated = await this.prisma.medicalActionCatalog.update({ where: { id }, data: { isActive } });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "MedicalActionCatalog",
      entityId: id,
      description: "Status aktif katalog tindakan diperbarui",
      metadata: { actorSub: actor.sub, isActive }
    });
    return updated;
  }

  private ensureUniqueCode(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("Kode tindakan sudah digunakan di rumah sakit ini");
    }
  }
}

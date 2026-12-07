/**
 * @file support-exams.service.ts
 * @path apps/backend/src/modules/support-exams/support-exams.service.ts
 * @description [F7 / AC-1] M9 "Pemeriksaan Lainnya" ekstensibel meniru pola F3 + F4.
 * - Kategori = teks bebas di katalog → tipe baru = baris baru, TANPA deploy kode.
 * - Order memakai ClinicalOrder yang SAMA dengan Lab/Radio (F3), hasil memakai
 *   rantai PENDING→VERIFIED→APPROVED yang SAMA dengan F4 (hanya APPROVED "tersedia").
 * - Tagihan memakai jalur BillingInvoice tunggal F6 (item dari katalog, bukan jalur baru).
 * DITAHAN: lingkup kategori + daftar indikator mutu + tarif + validator per profesi
 * (pemilik dokumen). NOL perubahan auth/guard/sesi, NOL seed demo, NOL hapus tabel lama.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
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
  AuditModule,
  ClinicalOrderType,
  LabResultStatus,
  Prisma
} from "@prisma/client";

import { toSkipTake } from "../../common/pagination/pagination";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { assertVisitOpen } from "../visit-closure/visit-open.util";

import {
  CreateSupportCatalogDto,
  CreateSupportOrderDto,
  InputSupportResultDto,
  ListSupportCatalogDto,
  ListSupportOrdersDto,
  SetSupportCatalogActiveDto,
  SetSupportOrderStatusDto,
  SetSupportResultStatusDto
} from "./dto/support-exam.dto";

/** Identitas dari SupabaseSsoGuard kanonis — TANPA klaim peran klinis baru. */
export type F7Actor = { sub: string; localUserId?: string };

const NEXT: Partial<Record<LabResultStatus, LabResultStatus>> = {
  [LabResultStatus.PENDING]: LabResultStatus.VERIFIED,
  [LabResultStatus.VERIFIED]: LabResultStatus.APPROVED
};

const ORDER_INCLUDE = {
  clinicalOrder: {
    select: {
      id: true,
      number: true,
      type: true,
      status: true,
      orderedAt: true,
      visit: {
        select: {
          id: true,
          jalur: true,
          endedAt: true,
          patient: { select: { id: true, mrn: true, name: true } },
          doctor: { select: { id: true, code: true, name: true } }
        }
      },
      doctor: { select: { id: true, code: true, name: true } }
    }
  },
  catalog: { select: { id: true, code: true, name: true, category: true } },
  visit: { select: { id: true } }
} satisfies Prisma.SupportExamOrderInclude;

function newOrderNumber(): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `ORD-${day}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

@Injectable()
export class SupportExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  /** Katalog ekstensibel: filter category = teks bebas, tanpa enum/kode baru. */
  async listCatalog(query: ListSupportCatalogDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.SupportExamCatalogWhereInput = {
      hospitalId: query.hospitalId ?? this.hospitalContext.getDefaultHospitalId()
    };
    if (query.category?.trim()) where.category = { contains: query.category.trim(), mode: "insensitive" };
    if (query.q?.trim()) {
      where.OR = [
        { code: { contains: query.q.trim(), mode: "insensitive" } },
        { name: { contains: query.q.trim(), mode: "insensitive" } }
      ];
    }
    const [total, data] = await Promise.all([
      this.prisma.supportExamCatalog.count({ where }),
      this.prisma.supportExamCatalog.findMany({
        where,
        skip,
        take,
        orderBy: [{ category: "asc" }, { code: "asc" }]
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async createCatalog(actor: F7Actor, input: CreateSupportCatalogDto) {
    const hospitalId = input.hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
    if (!hospital) throw new NotFoundException("Hospital tidak ditemukan");
    try {
      const row = await this.prisma.supportExamCatalog.create({
        data: {
          code: input.code.trim(),
          name: input.name.trim(),
          category: input.category.trim(),
          description: input.description,
          hospitalId,
          isActive: input.isActive ?? true
        }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.OTHER,
        entity: "SupportExamCatalog",
        entityId: row.id,
        description: "Kategori penunjang 'Lainnya' ditambahkan (ekstensibel, tarif DITAHAN)",
        metadata: { actorSub: actor.sub, code: row.code, category: row.category }
      });
      return row;
    } catch (error) {
      this.ensureUniqueCode(error, "Kode penunjang sudah digunakan di rumah sakit ini");
      throw error;
    }
  }

  async setCatalogActive(actor: F7Actor, id: string, dto: SetSupportCatalogActiveDto) {
    const row = await this.prisma.supportExamCatalog.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException("Katalog penunjang tidak ditemukan");
    const updated = await this.prisma.supportExamCatalog.update({ where: { id }, data: { isActive: dto.isActive } });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "SupportExamCatalog",
      entityId: id,
      description: "Status aktif katalog penunjang diperbarui",
      metadata: { actorSub: actor.sub, isActive: dto.isActive }
    });
    return updated;
  }

  async list(query: ListSupportOrdersDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.SupportExamOrderWhereInput = {};
    if (query.visitId) where.visitId = query.visitId;
    if (query.status) where.status = query.status;
    if (query.category?.trim()) where.catalog = { category: { contains: query.category.trim(), mode: "insensitive" } };
    if (query.q?.trim()) {
      where.OR = [
        { clinicalOrder: { number: { contains: query.q.trim(), mode: "insensitive" } } },
        { catalog: { name: { contains: query.q.trim(), mode: "insensitive" } } },
        { resultText: { contains: query.q.trim(), mode: "insensitive" } }
      ];
    }
    const [total, data] = await Promise.all([
      this.prisma.supportExamOrder.count({ where }),
      this.prisma.supportExamOrder.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: ORDER_INCLUDE
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  /** [F4 kontrak baca] Hanya APPROVED yang "tersedia" untuk RME/kasir/laporan. */
  async listAvailable(query: ListSupportOrdersDto) {
    return this.list({ ...query, status: LabResultStatus.APPROVED });
  }

  async get(id: string) {
    const row = await this.prisma.supportExamOrder.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!row) throw new NotFoundException("Order penunjang tidak ditemukan");
    return row;
  }

  /** [F7 / AC-1] Satu mekanisme order bersama — ClinicalOrder type OTHER_SUPPORT. */
  async create(actor: F7Actor, input: CreateSupportOrderDto) {
    const visit = await this.prisma.visit.findUnique({
      where: { id: input.visitId },
      select: { id: true, hospitalId: true }
    });
    if (!visit) throw new NotFoundException("Visit tidak ditemukan");
    // [F5 / AC-4] Kunjungan tertutup menolak order baru.
    await assertVisitOpen(this.prisma, visit.id);

    const doctor = await this.prisma.doctor.findUnique({ where: { id: input.doctorId }, select: { id: true } });
    if (!doctor) throw new NotFoundException("Dokter peminta tidak ditemukan");

    const catalog = await this.prisma.supportExamCatalog.findUnique({
      where: { id: input.catalogId },
      select: { id: true, hospitalId: true, isActive: true }
    });
    if (!catalog) throw new NotFoundException("Penunjang tidak ditemukan di katalog");
    if (!catalog.isActive) throw new BadRequestException("Penunjang tidak aktif di katalog");
    if (catalog.hospitalId !== visit.hospitalId) {
      throw new BadRequestException("Penunjang bukan milik rumah sakit kunjungan");
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const order = await tx.clinicalOrder.create({
        data: {
          number: newOrderNumber(),
          type: ClinicalOrderType.OTHER_SUPPORT,
          visitId: visit.id,
          doctorId: input.doctorId,
          notes: input.notes
        }
      });
      const row = await tx.supportExamOrder.create({
        data: { clinicalOrderId: order.id, visitId: visit.id, catalogId: catalog.id }
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.localUserId ?? null,
          action: AuditAction.CLINICAL_ORDER_CREATE,
          module: AuditModule.LABORATORY,
          entity: "ClinicalOrder",
          entityId: order.id,
          description: "Order penunjang 'Lainnya' dibuat via mekanisme order bersama",
          metadata: { actorSub: actor.sub, number: order.number, type: order.type, category: catalog.id }
        }
      });
      return row;
    });
    return this.get(created.id);
  }

  async setStatus(actor: F7Actor, id: string, dto: SetSupportOrderStatusDto) {
    const row = await this.get(id);
    if (!row.clinicalOrderId) throw new BadRequestException("Order penunjang tidak memiliki ClinicalOrder");
    await this.prisma.clinicalOrder.update({
      where: { id: row.clinicalOrderId },
      data: { status: dto.status }
    });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.CLINICAL_ORDER_STATUS,
      entity: "ClinicalOrder",
      entityId: row.clinicalOrderId,
      description: "Status order penunjang 'Lainnya' diperbarui",
      metadata: { actorSub: actor.sub, status: dto.status, type: ClinicalOrderType.OTHER_SUPPORT }
    });
    return this.get(id);
  }

  /** Input hasil generik — selalu mengembalikan status ke PENDING (butuh validasi ulang). */
  async inputResult(actor: F7Actor, id: string, dto: InputSupportResultDto) {
    const row = await this.get(id);
    await assertVisitOpen(this.prisma, row.visitId);
    if (!dto.resultText?.trim() && !dto.resultFileUrl?.trim()) {
      throw new BadRequestException("resultText atau resultFileUrl wajib diisi");
    }
    const updated = await this.prisma.supportExamOrder.update({
      where: { id },
      data: {
        resultText: dto.resultText,
        resultFileUrl: dto.resultFileUrl,
        status: LabResultStatus.PENDING,
        resultedAt: new Date(),
        verifiedAt: null,
        verifiedBySub: null
      }
    });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "SupportExamOrder",
      entityId: id,
      description: "Hasil penunjang 'Lainnya' diinput (menunggu validasi F4)",
      metadata: { actorSub: actor.sub, visitId: row.visitId }
    });
    return updated;
  }

  /** [F4 pola] PENDING→VERIFIED→APPROVED; hanya APPROVED yang tersedia hilir. */
  async setResultStatus(actor: F7Actor, id: string, dto: SetSupportResultStatusDto) {
    const row = await this.prisma.supportExamOrder.findUnique({ where: { id }, select: { status: true, visitId: true } });
    if (!row) throw new NotFoundException("Order penunjang tidak ditemukan");
    if (row.status === dto.status) throw new BadRequestException(`Hasil sudah berstatus ${row.status}`);
    if (NEXT[row.status] !== dto.status) {
      throw new BadRequestException(
        `Transisi ${row.status}→${dto.status} tidak diizinkan; rantai Fase 4: PENDING→VERIFIED→APPROVED`
      );
    }
    const updated = await this.prisma.supportExamOrder.update({
      where: { id },
      data: { status: dto.status, verifiedAt: new Date(), verifiedBySub: actor.sub }
    });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "SupportExamOrder",
      entityId: id,
      description: "Validasi hasil penunjang 'Lainnya' (pola F4)",
      metadata: { actorSub: actor.sub, visitId: row.visitId, status: dto.status }
    });
    return updated;
  }

  /**
   * [AC-1] Kapabilitas penagihan lewat jalur BillingInvoice TUNGGAL (F6):
   * mengembalikan item tagihan untuk dimasukkan ke POST /billing/invoices.
   * Tarif DITAHAN → price = 0 + status eksplisit, BUKAN angka karangan.
   */
  async billableItem(id: string) {
    const row = await this.get(id);
    if (row.status !== LabResultStatus.APPROVED) {
      throw new ConflictException("Hanya hasil APPROVED yang bisa ditagih (pola F4)");
    }
    return {
      supportOrderId: row.id,
      clinicalOrderId: row.clinicalOrderId,
      visitId: row.visitId,
      invoiceItem: {
        name: `${row.catalog.name} (${row.catalog.category})`,
        qty: 1,
        price: 0
      },
      tariffStatus: "BELUM_DITETAPKAN_PEMILIK_DOKUMEN",
      note: "Masukkan invoiceItem ke POST /v1/billing/invoices — jalur tagihan tunggal F6, tanpa endpoint billing baru"
    };
  }

  private ensureUniqueCode(error: unknown, message: string): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException(message);
    }
  }
}

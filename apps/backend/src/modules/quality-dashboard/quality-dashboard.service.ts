/**
 * @file quality-dashboard.service.ts
 * @path apps/backend/src/modules/quality-dashboard/quality-dashboard.service.ts
 * @description [F7 / AC-2] Kerangka dashboard Mutu (tahap 13) + ringkasan parsial
 * Pelayanan/Keuangan dari data F1–F6 (IN-4 menuju M15 penuh).
 * Daftar indikator mutu = DITAHAN pemilik/komite mutu (roadmap Fase 7 DITAHAN #1,
 * §8 celah 15). bila 0 indikator aktif → pesan EKSPLISIT, TANPA angka karangan.
 * ETL/mart & analitik keputusan = Fase 8 (DILARANG dipindahkan ke sini).
 * NOL perubahan auth/guard/sesi, NOL seed demo.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7 · plan/pm_simrs_0009_master_workflow.md tahap 13
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, LabResultStatus } from "@prisma/client";

import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import {
  CreateQualityIndicatorDto,
  ListQualityIndicatorsDto,
  SetQualityIndicatorActiveDto
} from "./dto/quality.dto";

/** Identitas dari SupabaseSsoGuard kanonis — TANPA klaim peran klinis baru. */
export type F7Actor = { sub: string; localUserId?: string };

const FRAMEWORK = {
  groups: ["PELAYANAN", "KEUANGAN", "MUTU", "ANALITIK"] as const,
  currentGroup: "MUTU",
  source: "plan/pm_simrs_0009_master_workflow.md tahap 13; plan/sa_simrs_0006_roadmap_fase.md Fase 7",
  scope: "Kerangka Mutu — parsial menuju M15 penuh (Fase 8)",
  dependencies: {
    operationalDataF1F6: "TERSEDIA",
    etlDataMart: "DITAHAN_FASE_8",
    analyticsDecision: "DITAHAN_FASE_8"
  },
  indicatorRule: "Indikator aktif HANYA bila ditetapkan pemilik/komite mutu — TANPA indikator karangan"
} as const;

@Injectable()
export class QualityDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  /** Daftar definisi indikator (tanpa nilai). isActive=false = belum disetujui pemilik. */
  async listIndicators(query: ListQualityIndicatorsDto) {
    const where = query.isActive ? { isActive: query.isActive === "true" } : {};
    return this.prisma.qualityIndicator.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { code: "asc" }]
    });
  }

  async registerIndicator(actor: F7Actor, dto: CreateQualityIndicatorDto) {
    try {
      const row = await this.prisma.qualityIndicator.create({
        data: {
          code: dto.code.trim(),
          name: dto.name.trim(),
          category: dto.category?.trim(),
          definition: dto.definition,
          source: dto.source,
          // Default false: pendaftaran definisi BUKAN persetujuan pemilik.
          isActive: false
        }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.OTHER,
        entity: "QualityIndicator",
        entityId: row.id,
        description: "Definisi indikator mutu didaftarkan (belum aktif, tanpa angka)",
        metadata: { actorSub: actor.sub, code: row.code }
      });
      return row;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        throw new ConflictException("Kode indikator sudah digunakan — gunakan koreksi, bukan duplikasi");
      }
      throw error;
    }
  }

  async setIndicatorActive(actor: F7Actor, id: string, dto: SetQualityIndicatorActiveDto) {
    const row = await this.prisma.qualityIndicator.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundException("Indikator mutu tidak ditemukan");
    const updated = await this.prisma.qualityIndicator.update({ where: { id }, data: { isActive: dto.isActive } });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "QualityIndicator",
      entityId: id,
      description: "Status aktif indikator mutu diperbarui (mencerminkan keputusan pemilik)",
      metadata: { actorSub: actor.sub, isActive: dto.isActive }
    });
    return updated;
  }

  /** [AC-2] Kerangka + indikator aktif + angka Nyata F1–F6 (bukan indikator mutu). */
  async dashboard() {
    const hid = this.hospitalContext.getDefaultHospitalId();
    const [indicators, visits, visitsByJalur, ordersByType, approvedSupport, invoiceCount, revenue, paid] =
      await Promise.all([
        this.prisma.qualityIndicator.findMany({
          where: { isActive: true },
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true, category: true, definition: true, source: true }
        }),
        this.prisma.visit.count({ where: { hospitalId: hid } }),
        this.prisma.visit.groupBy({
          by: ["jalur"],
          where: { hospitalId: hid },
          _count: { _all: true }
        }),
        this.prisma.clinicalOrder.groupBy({
          by: ["type"],
          where: { visit: { hospitalId: hid } },
          _count: { _all: true }
        }),
        this.prisma.supportExamOrder.count({
          where: { status: LabResultStatus.APPROVED, visit: { hospitalId: hid } }
        }),
        this.prisma.billingInvoice.count({ where: { visit: { hospitalId: hid } } }),
        this.prisma.billingInvoice.aggregate({
          _sum: { total: true },
          where: { visit: { hospitalId: hid } }
        }),
        this.prisma.billingInvoice.aggregate({
          _sum: { total: true },
          where: { status: "PAID", visit: { hospitalId: hid } }
        })
      ]);

    const approvedCount = indicators.length;
    return {
      framework: FRAMEWORK,
      indicators,
      approvedCount,
      status: approvedCount > 0 ? "DITETAPKAN_PEMILIK_DOKUMEN" : "BELUM_DITETAPKAN_PEMILIK_DOKUMEN",
      message:
        approvedCount > 0
          ? "Indikator mutu aktif berasal dari definisi yang ditetapkan pemilik/komite mutu."
          : "Indikator mutu belum ditetapkan pemilik dokumen — tidak ada angka indikator yang ditampilkan.",
      // Angka di bawah = agregasi data operasional F1–F6 NYATA, BUKAN indikator mutu.
      serviceSummary: {
        note: "Data operasional F1–F6 (bukan indikator mutu)",
        visits,
        visitsByJalur: visitsByJalur.map((row) => ({ jalur: row.jalur, count: row._count._all })),
        clinicalOrdersByType: ordersByType.map((row) => ({ type: row.type, count: row._count._all })),
        approvedSupportResults: approvedSupport
      },
      financialSummary: {
        note: "Data tagihan F2/F6 (bukan indikator mutu)",
        invoices: invoiceCount,
        total: revenue._sum.total ?? 0,
        paid: paid._sum.total ?? 0
      },
      generatedAt: new Date().toISOString()
    };
  }
}

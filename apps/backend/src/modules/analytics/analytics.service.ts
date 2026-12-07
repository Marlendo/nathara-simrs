/**
 * @file analytics.service.ts
 * @path apps/backend/src/modules/analytics/analytics.service.ts
 * @description [F8 / AC-2, AC-3, AC-4] Dashboard 4 kelompok + analitik keputusan
 * + status PACS — SEMUA angka berasal dari DATA MART (ditulis ETL), TANPA fallback
 * ke tabel operasional. Mart kosong/gagal = 503 eksplisit, bukan angka karangan.
 * Indikator final (Monitoring Kinerja/Evaluasi/Strategi) DITAHAN pemilik dokumen.
 * PACS DITAHAN — kolom file generik R2, BUKAN integrasi DICOM.
 * NOL perubahan auth/guard/sesi, NOL seed demo.
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";

import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { ETL_GROUPS, ETL_SCHEDULE, METRIC_LABELS } from "../etl/etl.types";

const PACKAGE_CODES = ["MONITORING_KINERJA", "EVALUASI", "STRATEGI_MANAJEMEN"] as const;

const PACS_STATUS = {
  integrated: false,
  status: "DITAHAN",
  claim: "PACS DITAHAN — kolom file generik, bukan PACS",
  spec: {
    dicom: "DITAHAN_PEMILIK",
    modality: "DITAHAN_PEMILIK",
    viewer: "DITAHAN_PEMILIK",
    vendor: "DITAHAN_PEMILIK"
  },
  existingCapability: "FileObject/R2 generik untuk hasil penunjang — TANPA DICOM/viewer/integrasi eksternal",
  source: "plan/sa_simrs_0006_roadmap_fase.md Fase 8; plan/pm_simrs_0009_master_workflow.md §8 celah 11"
} as const;

type FactRow = {
  groupCode: string;
  metricCode: string;
  dimension: string;
  value: { toNumber(): number };
  unit: string;
};

function formatAmount(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(value);
}

function isMartUnavailable(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return code === "P2021" || code === "P2022";
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  /** [AC-2] Empat kelompok dari mart. Tidak ada query operasional di service ini. */
  async dashboard(dateInput?: string) {
    const loaded = await this.loadFacts(dateInput);
    const indicators = await this.approvedIndicators();
    const groups = ETL_GROUPS.map((code) => ({
      code,
      source: "DATA_MART",
      status:
        code === "ANALITIK"
          ? "DITAHAN_PEMILIK"
          : loaded.facts.some((fact) => fact.groupCode === code)
            ? "TERSEDIA"
            : "BELUM_ADA_FAKTA_MART",
      metrics: loaded.facts
        .filter((fact) => fact.groupCode === code)
        .map((fact) => ({
          metricCode: fact.metricCode,
          label: METRIC_LABELS[fact.metricCode] ?? fact.metricCode,
          dimension: fact.dimension,
          unit: fact.unit,
          value: fact.value.toNumber(),
          valueFormatted: fact.unit === "IDR" ? formatAmount(fact.value.toNumber()) : null
        })),
      note:
        code === "ANALITIK"
          ? "Paket indikator keputusan DITAHAN pemilik — tidak ada angka indikator karangan."
          : "Angka = agregasi nyata hasil ETL di data mart, BUKAN indikator final yang disetujui pemilik."
    }));

    return {
      mart: loaded.mart,
      groups,
      indicatorPolicy: {
        status: indicators.length > 0 ? "DEFINISI_DISSETUJUI_NILAI_DITAHAN" : "DITAHAN_PEMILIK",
        approvedDefinitions: indicators,
        note: "Definisi dari registri F7 — tanpa nilai/ambang batas. Indikator final DITAHAN pemilik dokumen."
      },
      sourcePolicy: "HANYA data mart — TANPA fallback ke data operasional",
      generatedAt: new Date().toISOString()
    };
  }

  /** [AC-3] Monitoring Kinerja • Evaluasi • Strategi Manajemen — konsumen manajemen. */
  async decision(dateInput?: string) {
    const loaded = await this.loadFacts(dateInput);
    const indicators = await this.approvedIndicators();
    const supportingFacts = loaded.facts
      .filter((fact) => fact.groupCode === "PELAYANAN" || fact.groupCode === "KEUANGAN")
      .map((fact) => ({
        groupCode: fact.groupCode,
        metricCode: fact.metricCode,
        label: METRIC_LABELS[fact.metricCode] ?? fact.metricCode,
        dimension: fact.dimension,
        unit: fact.unit,
        value: fact.value.toNumber(),
        valueFormatted: fact.unit === "IDR" ? formatAmount(fact.value.toNumber()) : null
      }));

    return {
      framework: {
        packages: [...PACKAGE_CODES],
        consumer: "Manajemen (akses via guard SSO kanonis admin+SIMRS — NOL peran baru)",
        source: "plan/pm_simrs_0009_master_workflow.md tahap 14; plan/sa_simrs_0006_roadmap_fase.md Fase 8",
        schedule: ETL_SCHEDULE.window
      },
      packages: PACKAGE_CODES.map((code) => ({
        code,
        status: indicators.length > 0 ? "DEFINISI_DISSETUJUI_NILAI_DITAHAN" : "DITAHAN_PEMILIK",
        indicators,
        note:
          indicators.length > 0
            ? "Definisi indikator telah ditetapkan pemilik; nilai/ambang batas final BELUM ditetapkan."
            : "Paket indikator belum ditetapkan pemilik dokumen — tidak ada indikator karangan."
      })),
      supportingFacts,
      supportingNote: "Agregasi mart nyata sebagai bahan pertimbangan, BUKAN indikator keputusan final.",
      mart: loaded.mart,
      generatedAt: new Date().toISOString()
    };
  }

  /** [AC-4] Status PACS dinyatakan eksplisit — TANPA klaim integrasi. */
  pacsStatus() {
    return { ...PACS_STATUS };
  }

  private async approvedIndicators() {
    // Registri definsi F7 (kecil) — BUKAN query operasional berat dan BUKAN nilai indikator.
    return this.prisma.qualityIndicator.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, category: true, definition: true, source: true }
    });
  }

  private async loadFacts(dateInput?: string) {
    const run = await this.latestSuccess();
    const hospitalId = this.hospitalId();
    let businessDate: Date;

    if (dateInput) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        throw new BadRequestException("Format tanggal harus YYYY-MM-DD");
      }
      businessDate = new Date(`${dateInput}T00:00:00.000Z`);
      if (Number.isNaN(businessDate.getTime()) || businessDate.toISOString().slice(0, 10) !== dateInput) {
        throw new BadRequestException("Tanggal tidak valid");
      }
    } else {
      let first: { businessDate: Date } | null;
      try {
        first = await this.prisma.martDailyFact.findFirst({
          where: { runId: run.id, hospitalId },
          orderBy: { businessDate: "desc" },
          select: { businessDate: true }
        });
      } catch (error) {
        this.rethrowMartUnavailable(error);
        throw error;
      }
      if (!first) {
        throw new ServiceUnavailableException(
          "Data mart belum berisi fakta untuk RS ini — dashboard tidak membaca data operasional"
        );
      }
      businessDate = first.businessDate;
    }

    let facts: FactRow[];
    try {
      facts = await this.prisma.martDailyFact.findMany({
        where: { hospitalId, businessDate },
        orderBy: [{ groupCode: "asc" }, { metricCode: "asc" }, { dimension: "asc" }],
        select: {
          groupCode: true,
          metricCode: true,
          dimension: true,
          value: true,
          unit: true
        }
      });
    } catch (error) {
      this.rethrowMartUnavailable(error);
      throw error;
    }

    return {
      facts,
      mart: {
        status: "TERSEDIA",
        businessDate: businessDate.toISOString().slice(0, 10),
        runKey: run.runKey,
        finishedAt: run.finishedAt?.toISOString() ?? null,
        sourceWindow: { start: run.windowStart.toISOString(), end: run.windowEnd.toISOString() },
        note: "Sumber angka = data mart yang ditulis ETL — TANPA query operasional langsung"
      }
    };
  }

  private async latestSuccess() {
    try {
      const run = await this.prisma.martEtlRun.findFirst({
        where: { status: "SUCCESS" },
        orderBy: { finishedAt: "desc" },
        select: {
          id: true,
          runKey: true,
          finishedAt: true,
          windowStart: true,
          windowEnd: true
        }
      });
      if (!run) {
        throw new ServiceUnavailableException(
          "Data mart belum tersedia — belum ada ETL sukses; dashboard TIDAK membaca data operasional"
        );
      }
      return run;
    } catch (error) {
      this.rethrowMartUnavailable(error);
      throw error;
    }
  }

  private hospitalId(): string {
    try {
      return this.hospitalContext.getDefaultHospitalId();
    } catch {
      throw new ServiceUnavailableException("Data mart tidak dapat discoped — RS default belum tersedia");
    }
  }

  private rethrowMartUnavailable(error: unknown): void {
    if (isMartUnavailable(error)) {
      throw new ServiceUnavailableException(
        "Tabel data mart tidak tersedia — dashboard eksplisit error, TANPA fallback ke data operasional"
      );
    }
  }
}

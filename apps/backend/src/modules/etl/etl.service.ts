/**
 * @file etl.service.ts
 * @path apps/backend/src/modules/etl/etl.service.ts
 * @description [F8 / AC-1] Job ETL terjadwal + idempoten + tercatat: ekstrak operasional
 * → validasi → tulis data mart. Gagal = alert + retry terdokumentasi, TANPA data setengah.
 * ETL satu-satunya penulis mart; dashboard (F8 / AC-2) HANYA membaca mart.
 * NOL perubahan auth/guard/sesi, NOL backfill diam-diam, NOL seed demo, NOL dep baru.
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import { ConflictException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { AuditAction, LabResultStatus, Prisma } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import {
  ETL_SCHEDULE,
  ETL_SOURCES,
  ETL_UNITS,
  EtlTrigger,
  EtlValidationError,
  EtlWindow,
  MartFactDraft,
  previousJakartaDay
} from "./etl.types";

type ExtractedBatch = { drafts: MartFactDraft[]; sourceRows: number };

/** Angka nyata hasil agregasi — konversi Decimal Prisma tanpa pembulatan karangan. */
function toDecimal(value: Prisma.Decimal | number | null | undefined): Prisma.Decimal {
  return new Prisma.Decimal(value ?? 0);
}

@Injectable()
export class EtlService {
  private readonly logger = new Logger(EtlService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  /** [AC-1] Jadwal batch: 02:00 Asia/Jakarta, jendela H-1, eksekusi diserialisasi. */
  @Cron(CronExpression.EVERY_DAY_AT_2AM, {
    name: ETL_SCHEDULE.name,
    timeZone: ETL_SCHEDULE.timeZone,
    waitForCompletion: true
  })
  async scheduledRun(): Promise<void> {
    try {
      await this.run("SCHEDULED");
    } catch {
      // run() sudah mencatat status FAILED + alert + audit. Jangan lempar ke scheduler.
    }
  }

  /** Eksekusi H-1. Retry dengan kunci SAMA menimpa fakta yang sama (idempoten). */
  async run(trigger: EtlTrigger, actorSub?: string) {
    if (this.running) {
      throw new ConflictException("ETL sedang berjalan — retry setelah selesai");
    }
    this.running = true;

    const startedAt = new Date();
    const window = previousJakartaDay(startedAt);
    const runKey = `${window.key}:${trigger}`;
    let sourceRows = 0;
    let writtenRows = 0;

    try {
      const batch = await this.extract(window);
      sourceRows = batch.sourceRows;
      this.validate(batch.drafts);
      writtenRows = batch.drafts.length;

      const durationMs = Math.max(0, Date.now() - startedAt.getTime());
      const finishedAt = new Date();
      const run = await this.prisma.$transaction(async (tx) => {
        const row = await tx.martEtlRun.upsert({
          where: { runKey },
          create: {
            runKey,
            trigger,
            status: "SUCCESS",
            attempt: 1,
            sources: ETL_SOURCES.join(","),
            sourceRows,
            writtenRows,
            failedRows: 0,
            durationMs,
            errorCode: null,
            actorSub: actorSub ?? null,
            windowStart: window.start,
            windowEnd: window.end,
            startedAt,
            finishedAt
          },
          update: {
            status: "SUCCESS",
            attempt: { increment: 1 },
            sources: ETL_SOURCES.join(","),
            sourceRows,
            writtenRows,
            failedRows: 0,
            durationMs,
            errorCode: null,
            actorSub: actorSub ?? null,
            windowStart: window.start,
            windowEnd: window.end,
            finishedAt
          }
        });

        for (const draft of batch.drafts) {
          await tx.martDailyFact.upsert({
            where: {
              hospitalId_businessDate_groupCode_metricCode_dimension: {
                hospitalId: draft.hospitalId,
                businessDate: draft.businessDate,
                groupCode: draft.groupCode,
                metricCode: draft.metricCode,
                dimension: draft.dimension
              }
            },
            create: { ...draft, runId: row.id },
            update: { value: draft.value, unit: draft.unit, runId: row.id }
          });
        }
        return row;
      });

      await this.audit
        .create({
          action: AuditAction.OTHER,
          entity: "MartEtlRun",
          entityId: run.id,
          actorId: null,
          description: "ETL sukses — fakta mart ditulis (idempoten)",
          metadata: {
            runKey,
            trigger,
            businessDate: window.key,
            sourceRows,
            writtenRows,
            failedRows: 0,
            durationMs,
            sources: ETL_SOURCES.join(",")
          }
        })
        .catch(() => undefined);

      return {
        status: "SUCCESS",
        runKey,
        businessDate: window.key,
        sourceRows,
        writtenRows,
        failedRows: 0,
        durationMs,
        sources: [...ETL_SOURCES]
      };
    } catch (error) {
      const isValidation = error instanceof EtlValidationError;
      const failedRows = isValidation ? error.issues.length : 1;
      const errorCode = isValidation ? "VALIDATION_FAILED" : "EXTRACTION_FAILED";
      const durationMs = Math.max(0, Date.now() - startedAt.getTime());
      await this.recordFailure({
        runKey,
        trigger,
        actorSub,
        window,
        startedAt,
        durationMs,
        sourceRows,
        failedRows,
        errorCode
      });
      if (trigger !== "SCHEDULED") {
        throw new ServiceUnavailableException(
          `ETL gagal (${errorCode}) — tidak ada fakta mart yang ditulis; lihat catatan run`
        );
      }
      return {
        status: "FAILED",
        runKey,
        businessDate: window.key,
        sourceRows,
        writtenRows: 0,
        failedRows,
        durationMs,
        errorCode
      };
    } finally {
      this.running = false;
    }
  }

  /** Riwayat run untuk pembuktian AC-1 (sumber/baris/gagal/durasi). */
  async listRuns(limit: number) {
    const take = Math.min(Math.max(Math.trunc(limit), 1), 100);
    return this.prisma.martEtlRun.findMany({
      take,
      orderBy: { startedAt: "desc" },
      select: {
        id: true,
        runKey: true,
        trigger: true,
        status: true,
        attempt: true,
        sources: true,
        sourceRows: true,
        writtenRows: true,
        failedRows: true,
        durationMs: true,
        errorCode: true,
        windowStart: true,
        windowEnd: true,
        startedAt: true,
        finishedAt: true
      }
    });
  }

  async status() {
    const latest = await this.prisma.martEtlRun.findFirst({
      orderBy: { startedAt: "desc" },
      select: {
        runKey: true,
        status: true,
        sourceRows: true,
        writtenRows: true,
        failedRows: true,
        durationMs: true,
        errorCode: true,
        windowStart: true,
        windowEnd: true,
        finishedAt: true
      }
    });
    return { schedule: ETL_SCHEDULE, latest };
  }

  private async recordFailure(input: {
    runKey: string;
    trigger: EtlTrigger;
    actorSub?: string;
    window: EtlWindow;
    startedAt: Date;
    durationMs: number;
    sourceRows: number;
    failedRows: number;
    errorCode: string;
  }) {
    const finishedAt = new Date();
    try {
      const row = await this.prisma.martEtlRun.upsert({
        where: { runKey: input.runKey },
        create: {
          runKey: input.runKey,
          trigger: input.trigger,
          status: "FAILED",
          attempt: 1,
          sources: ETL_SOURCES.join(","),
          sourceRows: input.sourceRows,
          writtenRows: 0,
          failedRows: input.failedRows,
          durationMs: input.durationMs,
          errorCode: input.errorCode,
          actorSub: input.actorSub ?? null,
          windowStart: input.window.start,
          windowEnd: input.window.end,
          startedAt: input.startedAt,
          finishedAt
        },
        update: {
          status: "FAILED",
          attempt: { increment: 1 },
          sources: ETL_SOURCES.join(","),
          sourceRows: input.sourceRows,
          writtenRows: 0,
          failedRows: input.failedRows,
          durationMs: input.durationMs,
          errorCode: input.errorCode,
          windowStart: input.window.start,
          windowEnd: input.window.end,
          finishedAt
        }
      });
      // [AC-1] Alert = log tetap + audit trail. TANPA nilai data/secret di log.
      this.logger.warn(
        `etl-alert label=etl-run-failed code=${input.errorCode} runKey=${input.runKey} failedRows=${input.failedRows}`
      );
      await this.audit
        .create({
          action: AuditAction.OTHER,
          entity: "MartEtlRun",
          entityId: row.id,
          description: "ETL gagal — alert dicatat, TANPA fakta mart setengah",
          metadata: {
            runKey: input.runKey,
            trigger: input.trigger,
            errorCode: input.errorCode,
            failedRows: input.failedRows,
            durationMs: input.durationMs,
            retry: ETL_SCHEDULE.retry
          }
        })
        .catch(() => undefined);
    } catch {
      // Tetap alert meski pencatatan gagal — jangan sembunyikan kegagalan.
      this.logger.error(`etl-alert label=etl-run-record-failed code=${input.errorCode}`);
    }
  }

  private async extract(window: EtlWindow): Promise<ExtractedBatch> {
    const hospitals = await this.prisma.hospital.findMany({
      where: { status: "ACTIVE" },
      select: { id: true }
    });
    const drafts: MartFactDraft[] = [];
    let sourceRows = 0;

    for (const hospital of hospitals) {
      const whereVisit = {
        hospitalId: hospital.id,
        visitDate: { gte: window.start, lt: window.end }
      };
      const [visits, ordersByType, approvedLab, approvedRadio, approvedSupport, invoices, paidInvoices] =
        await Promise.all([
          this.prisma.visit.findMany({
            where: whereVisit,
            select: { jalur: true, closureType: true }
          }),
          this.prisma.clinicalOrder.groupBy({
            by: ["type"],
            where: { visit: whereVisit },
            _count: { _all: true }
          }),
          this.prisma.laboratoryResult.count({
            where: { status: LabResultStatus.APPROVED, order: { visit: whereVisit } }
          }),
          this.prisma.radiologyResult.count({
            where: { status: LabResultStatus.APPROVED, order: { visit: whereVisit } }
          }),
          this.prisma.supportExamOrder.count({
            where: { status: LabResultStatus.APPROVED, visit: whereVisit }
          }),
          this.prisma.billingInvoice.aggregate({
            _sum: { total: true },
            _count: { _all: true },
            where: { visit: whereVisit }
          }),
          // [F6] BillingInvoice = SATU-SATUNYA jalur invoice aktif. Billing/Payment
          // diarsipkan (0 baris, trigger freeze) — jangan dipakai sebagai sumber angka.
          this.prisma.billingInvoice.aggregate({
            _sum: { total: true },
            _count: { _all: true },
            where: { status: "PAID", visit: whereVisit }
          })
        ]);

      const add = (
        groupCode: MartFactDraft["groupCode"],
        metricCode: string,
        dimension: string,
        value: Prisma.Decimal | number | null | undefined,
        unit: MartFactDraft["unit"]
      ) => {
        drafts.push({
          hospitalId: hospital.id,
          businessDate: window.businessDate,
          groupCode,
          metricCode,
          dimension,
          value: toDecimal(value),
          unit
        });
      };

      add("PELAYANAN", "VISITS_TOTAL", "ALL", visits.length, ETL_UNITS.COUNT);
      for (const jalur of ["RAJAL", "IGD", "RANAP"] as const) {
        add("PELAYANAN", "VISITS_BY_JALUR", jalur, visits.filter((v) => v.jalur === jalur).length, ETL_UNITS.COUNT);
      }
      add(
        "PELAYANAN",
        "VISITS_CLOSED",
        "ALL",
        visits.filter((v) => v.closureType !== null).length,
        ETL_UNITS.COUNT
      );
      for (const row of ordersByType) {
        add("PELAYANAN", "CLINICAL_ORDERS_BY_TYPE", row.type, row._count._all, ETL_UNITS.COUNT);
      }
      add("PELAYANAN", "RESULTS_APPROVED_LAB", "ALL", approvedLab, ETL_UNITS.COUNT);
      add("PELAYANAN", "RESULTS_APPROVED_RADIOLOGY", "ALL", approvedRadio, ETL_UNITS.COUNT);
      add("PELAYANAN", "RESULTS_APPROVED_SUPPORT", "ALL", approvedSupport, ETL_UNITS.COUNT);

      add("KEUANGAN", "INVOICES_TOTAL", "ALL", invoices._count._all, ETL_UNITS.COUNT);
      add("KEUANGAN", "INVOICE_AMOUNT_TOTAL", "ALL", invoices._sum.total, ETL_UNITS.IDR);
      add("KEUANGAN", "PAID_INVOICES_COUNT", "ALL", paidInvoices._count._all, ETL_UNITS.COUNT);
      add("KEUANGAN", "PAID_AMOUNT_TOTAL", "ALL", paidInvoices._sum.total, ETL_UNITS.IDR);

      sourceRows +=
        visits.length +
        ordersByType.reduce((sum, row) => sum + row._count._all, 0) +
        approvedLab +
        approvedRadio +
        approvedSupport +
        invoices._count._all;
    }

    return { drafts, sourceRows };
  }

  /** Validasi minimal SEBELUM tulis: satu temuan = seluruh batch dibatalkan. */
  private validate(drafts: MartFactDraft[]): void {
    const issues: string[] = [];
    if (drafts.length === 0) issues.push("NOL fakta hasil ekstraksi");
    if (!ETL_SOURCES.length) issues.push("Daftar sumber kosong");
    for (const draft of drafts) {
      const value = draft.value.toNumber();
      if (!Number.isFinite(value) || value < 0) issues.push(`nilai tidak valid: ${draft.metricCode}`);
      if (!draft.hospitalId) issues.push("hospitalId kosong");
      if (!draft.metricCode || !draft.unit) issues.push("metrik/satuan kosong");
      if (!draft.dimension) issues.push("dimensi kosong");
    }
    if (issues.length > 0) throw new EtlValidationError(issues);
  }
}

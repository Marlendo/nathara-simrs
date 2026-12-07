/**
 * @file result-validation.service.ts
 * @path apps/backend/src/modules/result-validation/result-validation.service.ts
 * @description [F4 / AC-1..4] Rantai hasil Input→Validasi→Tersedia (M10 / tahap 8).
 * - Lab: menulis LabResultStatus VERIFIED/APPROVED yang sebelumnya enum-mati + LAB_RESULT_VERIFY.
 * - Radio: status memakai enum yang sama (diizinkan roadmap IN-2) + RADIOLOGY_RESULT_VERIFY.
 * - Aturan baca: yang "tersedia" untuk RME/kasir/laporan HANYA APPROVED; PENDING tidak bocor.
 * - Aktor = identitas SSO kanonis (localUserId bila dipetakan) → AuditLog.actorId + metadata
 *   + LaboratoryResult.verifiedById / RadiologyResult.verifiedById.
 * DITAHAN (roadmap Fase 4): validator per profesi, VERIFIED-vs-APPROVED final, CANCELLED.
 * NOL perubahan auth/guard/sesi, NOL seed demo, NOL ubah data historis.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 4 · plan/pm_simrs_0009_master_workflow.md tahap 8
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, AuditModule, LabResultStatus } from "@prisma/client";

import { toSkipTake } from "../../common/pagination/pagination";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import {
  ListAvailableResultsDto,
  ListResultWorklistDto,
  SetResultStatusDto
} from "./dto/result-validation.dto";

/** Identitas dari SupabaseSsoGuard kanonis — TANPA klaim peran klinis baru. */
export type ResultValidationActor = { sub: string; localUserId?: string };
export type ResultKind = "LABORATORY" | "RADIOLOGY";

export type ResultRow = {
  id: string;
  kind: ResultKind;
  status: LabResultStatus;
  /** Kontrak baca hilir: hanya APPROVED yang boleh dikonsumsi RME/kasir/laporan. */
  available: boolean;
  orderId: string;
  orderLabel: string;
  detail: string | null;
  visitId: string;
  patientName: string;
  mrn: string | null;
  resultedAt: string;
  verifiedAt: string | null;
  verifiedById: string | null;
};

const NEXT: Partial<Record<LabResultStatus, LabResultStatus>> = {
  [LabResultStatus.PENDING]: LabResultStatus.VERIFIED,
  [LabResultStatus.VERIFIED]: LabResultStatus.APPROVED
};

function actorId(actor: ResultValidationActor): string | null {
  return actor.localUserId ?? null;
}

function auditMetadata(actor: ResultValidationActor, extra: Record<string, unknown>) {
  return {
    ...extra,
    actorSub: actor.sub,
    ...(actor.localUserId ? { actorLocalUserId: actor.localUserId } : {})
  };
}

@Injectable()
export class ResultValidationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  private ensureTransition(from: LabResultStatus, to: LabResultStatus) {
    if (from === to) {
      throw new BadRequestException(`Hasil sudah berstatus ${from}`);
    }
    if (NEXT[from] !== to) {
      throw new BadRequestException(
        `Transisi ${from}→${to} tidak diizinkan; rantai Fase 4: PENDING→VERIFIED→APPROVED`
      );
    }
  }

  /** Worklist operasional: menampilkan semua status untuk aksi Input/Validasi. */
  async worklist(query: ListResultWorklistDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const statusWhere = query.status ? { status: query.status } : {};
    const q = query.q?.trim();
    const search = q
      ? {
          OR: [
            { parameter: { contains: q, mode: "insensitive" as const } },
            { order: { visit: { patient: { name: { contains: q, mode: "insensitive" as const } } } } },
            { order: { testType: { contains: q, mode: "insensitive" as const } } }
          ]
        }
      : {};
    const wantLabs = !query.kind || query.kind === "LABORATORY";
    const wantRadios = !query.kind || query.kind === "RADIOLOGY";

    const [labs, radios] = await Promise.all([
      wantLabs
        ? this.prisma.laboratoryResult.findMany({
            where: { ...statusWhere, ...search },
            skip,
            take,
            orderBy: { resultedAt: "desc" },
            include: {
              order: {
                select: {
                  id: true,
                  testType: true,
                  visit: { select: { id: true, patient: { select: { id: true, mrn: true, name: true } } } }
                }
              }
            }
          })
        : Promise.resolve([]),
      wantRadios
        ? this.prisma.radiologyResult.findMany({
            where: {
              ...statusWhere,
              ...(q
                ? {
                    OR: [
                      { description: { contains: q, mode: "insensitive" as const } },
                      { impression: { contains: q, mode: "insensitive" as const } },
                      { order: { examType: { contains: q, mode: "insensitive" as const } } },
                      { order: { visit: { patient: { name: { contains: q, mode: "insensitive" as const } } } } }
                    ]
                  }
                : {})
            },
            skip,
            take,
            orderBy: { resultedAt: "desc" },
            include: {
              order: {
                select: {
                  id: true,
                  examType: true,
                  visit: { select: { id: true, patient: { select: { id: true, mrn: true, name: true } } } }
                }
              }
            }
          })
        : Promise.resolve([])
    ]);

    const data = [
      ...labs.map((r) => ({
        id: r.id,
        kind: "LABORATORY" as const,
        status: r.status,
        available: r.status === LabResultStatus.APPROVED,
        orderId: r.order.id,
        orderLabel: r.order.testType,
        detail: [r.parameter, r.value, r.unit].filter(Boolean).join(" ") || null,
        visitId: r.order.visit.id,
        patientName: r.order.visit.patient.name,
        mrn: r.order.visit.patient.mrn,
        resultedAt: r.resultedAt.toISOString(),
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        verifiedById: r.verifiedById
      })),
      ...radios.map((r) => ({
        id: r.id,
        kind: "RADIOLOGY" as const,
        status: r.status,
        available: r.status === LabResultStatus.APPROVED,
        orderId: r.order.id,
        orderLabel: r.order.examType,
        detail: r.impression ?? r.description,
        visitId: r.order.visit.id,
        patientName: r.order.visit.patient.name,
        mrn: r.order.visit.patient.mrn,
        resultedAt: r.resultedAt.toISOString(),
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        verifiedById: r.verifiedById
      }))
    ].sort((a, b) => b.resultedAt.localeCompare(a.resultedAt));

    return { data, meta: { page, limit, total: data.length } };
  }

  /** [F4 / AC-3] Satu-satunya kontrak baca "tersedia" — HANYA APPROVED. */
  async available(query: ListAvailableResultsDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const visitWhere = query.visitId ? { order: { visitId: query.visitId } } : {};
    const wantLabs = !query.kind || query.kind === "LABORATORY";
    const wantRadios = !query.kind || query.kind === "RADIOLOGY";

    const [labs, radios] = await Promise.all([
      wantLabs
        ? this.prisma.laboratoryResult.findMany({
            where: { status: LabResultStatus.APPROVED, ...visitWhere },
            skip,
            take,
            orderBy: { verifiedAt: "desc" },
            include: {
              order: {
                select: {
                  id: true,
                  testType: true,
                  visit: { select: { id: true, patient: { select: { id: true, mrn: true, name: true } } } }
                }
              }
            }
          })
        : Promise.resolve([]),
      wantRadios
        ? this.prisma.radiologyResult.findMany({
            where: { status: LabResultStatus.APPROVED, ...visitWhere },
            skip,
            take,
            orderBy: { verifiedAt: "desc" },
            include: {
              order: {
                select: {
                  id: true,
                  examType: true,
                  visit: { select: { id: true, patient: { select: { id: true, mrn: true, name: true } } } }
                }
              }
            }
          })
        : Promise.resolve([])
    ]);

    const rows: ResultRow[] = [
      ...labs.map((r) => ({
        id: r.id,
        kind: "LABORATORY" as const,
        status: r.status,
        available: true,
        orderId: r.order.id,
        orderLabel: r.order.testType,
        detail: [r.parameter, r.value, r.unit].filter(Boolean).join(" ") || null,
        visitId: r.order.visit.id,
        patientName: r.order.visit.patient.name,
        mrn: r.order.visit.patient.mrn,
        resultedAt: r.resultedAt.toISOString(),
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        verifiedById: r.verifiedById
      })),
      ...radios.map((r) => ({
        id: r.id,
        kind: "RADIOLOGY" as const,
        status: r.status,
        available: true,
        orderId: r.order.id,
        orderLabel: r.order.examType,
        detail: r.impression ?? r.description,
        visitId: r.order.visit.id,
        patientName: r.order.visit.patient.name,
        mrn: r.order.visit.patient.mrn,
        resultedAt: r.resultedAt.toISOString(),
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        verifiedById: r.verifiedById
      }))
    ].sort((a, b) => (b.verifiedAt ?? "").localeCompare(a.verifiedAt ?? ""));

    return { data: rows, meta: { page, limit, total: rows.length } };
  }

  /** [F4 / AC-1] Lab: PENDING→VERIFIED→APPROVED ditulis + AuditAction.LAB_RESULT_VERIFY. */
  async setLaboratoryStatus(actor: ResultValidationActor, resultId: string, dto: SetResultStatusDto) {
    const result = await this.prisma.laboratoryResult.findUnique({
      where: { id: resultId },
      include: { order: { select: { id: true } } }
    });
    if (!result) throw new NotFoundException("Laboratory result not found");
    this.ensureTransition(result.status, dto.status);

    const now = new Date();
    const updated = await this.prisma.laboratoryResult.update({
      where: { id: resultId },
      data: { status: dto.status, verifiedAt: now, verifiedById: actorId(actor) }
    });

    await this.audit.create({
      actorId: actorId(actor),
      action: AuditAction.LAB_RESULT_VERIFY,
      module: AuditModule.LABORATORY,
      entity: "LaboratoryResult",
      entityId: resultId,
      description: `Validasi hasil lab ${result.status}→${dto.status}`,
      metadata: auditMetadata(actor, {
        resultId,
        orderId: result.order.id,
        from: result.status,
        to: dto.status,
        verifiedAt: now.toISOString()
      })
    });

    return {
      id: updated.id,
      kind: "LABORATORY" as const,
      status: updated.status,
      available: updated.status === LabResultStatus.APPROVED,
      verifiedAt: updated.verifiedAt?.toISOString() ?? null,
      verifiedById: updated.verifiedById
    };
  }

  /** [F4 / AC-2] Radio: pola transisi identik + AuditAction.RADIOLOGY_RESULT_VERIFY. */
  async setRadiologyStatus(actor: ResultValidationActor, resultId: string, dto: SetResultStatusDto) {
    const result = await this.prisma.radiologyResult.findUnique({
      where: { id: resultId },
      include: { order: { select: { id: true } } }
    });
    if (!result) throw new NotFoundException("Radiology result not found");
    this.ensureTransition(result.status, dto.status);

    const now = new Date();
    const updated = await this.prisma.radiologyResult.update({
      where: { id: resultId },
      data: { status: dto.status, verifiedAt: now, verifiedById: actorId(actor) }
    });

    await this.audit.create({
      actorId: actorId(actor),
      action: AuditAction.RADIOLOGY_RESULT_VERIFY,
      module: AuditModule.RADIOLOGY,
      entity: "RadiologyResult",
      entityId: resultId,
      description: `Validasi hasil radiologi ${result.status}→${dto.status}`,
      metadata: auditMetadata(actor, {
        resultId,
        orderId: result.order.id,
        from: result.status,
        to: dto.status,
        verifiedAt: now.toISOString()
      })
    });

    return {
      id: updated.id,
      kind: "RADIOLOGY" as const,
      status: updated.status,
      available: updated.status === LabResultStatus.APPROVED,
      verifiedAt: updated.verifiedAt?.toISOString() ?? null,
      verifiedById: updated.verifiedById
    };
  }
}

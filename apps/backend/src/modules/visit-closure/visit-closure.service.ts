/**
 * @file visit-closure.service.ts
 * @path apps/backend/src/modules/visit-closure/visit-closure.service.ts
 * @description [F5 / AC-1..4] Penutupan kunjungan eksplisit (tahap 9:
 * Tagihan • Penjamin • Pembayaran • Pulang • Discharge • Rujukan).
 * - `record`: tulis 3 bentuk keluaran (PULANG/DISCHARGE/RUJUKAN) + penanda Visit + audit.
 * - `end`: cek lunas/tertanggung-penjamin + RME FINAL + resume terbit + penanda, baru tutup.
 * - Visit tertutup = read-only (dipakai hook di order/hasil/billing F2–F4).
 * SA-SIMRS-0033 / F-1: `const tenant = requireTenantHospitalId(actor);` dengan actor
 * wajib di setiap method (ADMIN_SSO → null lintas RS; tanpa actor/hospitalId → 403).
 * DITAHAN (roadmap Fase 5): kriteria tutup final, kasir↔RME urutan (§9.5), beda
 * Pulang vs Discharge, rujukan internal/eksternal + format surat, pengecualian koreksi.
 * NOL perubahan auth/guard/sesi, NOL seed demo, NOL data historis diubah.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5 · plan/pm_simrs_0009_master_workflow.md tahap 9
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  AppointmentStatus,
  AuditAction,
  AuditModule,
  MedicalRecordStatus,
  VisitStatus
} from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";

import { RecordClosureDto } from "./dto/visit-closure.dto";

/** Principal penuh dari guard (internal maupun ADMIN_SSO) — TANPA klaim peran klinis baru. */
export type VisitClosureActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId" | "sub">;

@Injectable()
export class VisitClosureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  /** Aktor audit = localUserId bila ada; actorSub hanya untuk ADMIN_SSO; fallback supabaseSub jalur SSO lama. */
  private async resolveActor(actor?: VisitClosureActor) {
    if (actor?.localUserId) {
      return {
        actorId: actor.localUserId as string | null,
        actorSub: actor.principalKind === "ADMIN_SSO" ? (actor.sub ?? null) : null
      };
    }
    const actorSub = actor?.sub ?? null;
    if (!actorSub) return { actorId: null as string | null, actorSub: null as string | null };
    const user = await this.prisma.user.findUnique({
      where: { supabaseSub: actorSub },
      select: { id: true }
    });
    return { actorId: user?.id ?? null, actorSub };
  }

  /** Kontrak baca penutupan untuk FE (detail kunjungan). */
  async get(visitId: string, actor: VisitClosureActor) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true, endedAt: true, closureType: true }
    });
    if (!visit) throw new NotFoundException("Visit tidak ditemukan");
    const closure = await this.prisma.visitClosure.findUnique({ where: { visitId } });
    return {
      visitId: visit.id,
      closureType: visit.closureType,
      endedAt: visit.endedAt,
      closure
    };
  }

  /** [F5 / AC-2] Catat Pulang/Discharge/Rujukan. Boleh dikoreksi SEBELUM `end`. */
  async record(actor: VisitClosureActor, visitId: string, dto: RecordClosureDto) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true, endedAt: true }
    });
    if (!visit) throw new NotFoundException("Visit tidak ditemukan");
    if (visit.endedAt) {
      throw new BadRequestException("Kunjungan sudah ditutup — penutupan tidak bisa diubah (Fase 5 read-only)");
    }

    const resolved = await this.resolveActor(actor);
    const now = new Date();
    const data = {
      type: dto.type,
      closedAt: now,
      destination: dto.destination ?? null,
      notes: dto.notes ?? null,
      actorSub: resolved.actorSub,
      actorLocalId: resolved.actorId
    };

    const closure = await this.prisma.$transaction(async (tx: any) => {
      const saved = await tx.visitClosure.upsert({
        where: { visitId },
        create: { visitId, ...data },
        update: data
      });
      await tx.visit.update({ where: { id: visitId }, data: { closureType: dto.type } });
      return saved;
    });

    await this.audit.create({
      actorId: resolved.actorId,
      action: AuditAction.VISIT_CLOSURE,
      module: AuditModule.MEDICAL_RECORD,
      entity: "VisitClosure",
      entityId: closure.id,
      description: `Penutupan kunjungan dicatat: ${dto.type}`,
      metadata: {
        visitId,
        type: dto.type,
        actorSub: resolved.actorSub,
        ...(dto.destination ? { destination: dto.destination } : {})
      }
    });

    return { ...closure, endedAt: visit.endedAt };
  }

  /**
   * [F5 / AC-1..4] Tutup kunjungan hanya bila: penanda eksplisit ADA, tagihan
   * lunas/tertanggung penjamin, dan RME ADA. Semua penolakan = 400 dengan pesan jelas.
   */
  async end(actor: VisitClosureActor, visitId: string) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: {
        id: true,
        appointmentId: true,
        endedAt: true,
        closureType: true,
        guarantorId: true,
        invoice: { select: { id: true, status: true, guarantorId: true } },
        medicalRecord: { select: { id: true, status: true } },
        // [F6 / AC-2] Resume wajib sudah terbit saat Visit ditutup.
        resume: { select: { id: true } }
      }
    });
    if (!visit) throw new NotFoundException("Visit tidak ditemukan");
    if (visit.endedAt) {
      throw new BadRequestException("Kunjungan sudah ditutup — aksi end tidak bisa diulang (Fase 5 read-only)");
    }

    // [AC-2] Pulang/Discharge/Rujukan wajib eksplisit sebelum end.
    if (!visit.closureType) {
      throw new BadRequestException(
        "Penutupan belum dicatat — pilih PULANG, DISCHARGE, atau RUJUKAN terlebih dahulu (Fase 5 AC-2)"
      );
    }

    // [AC-1] Lunas ATAU tertanggung penjamin (penjamin invoice = penjamin visit, F2 AC-3).
    // Sumber tagihan = BillingInvoice (jalur yang dipakai FE); Billing warisan dibekukan
    // dan disatukan di Fase 6 — sengaja tidak dijadikan dasar di sini.
    const invoicePaid = visit.invoice?.status === "PAID";
    const guarantorCovered =
      Boolean(visit.guarantorId) &&
      Boolean(visit.invoice) &&
      visit.invoice?.guarantorId === visit.guarantorId;
    if (!invoicePaid && !guarantorCovered) {
      throw new BadRequestException(
        "Tagihan kunjungan belum lunas/tertanggung penjamin — selesaikan pembayaran sebelum menutup kunjungan (Fase 5 AC-1)"
      );
    }

    // [AC-3 / F6] Fase 5 mensyaratkan RME ADA; Fase 6 memutus final-vs-resume:
    // tagihan jelas → RME FINAL → resume terbit → Visit boleh ditutup.
    if (!visit.medicalRecord) {
      throw new BadRequestException(
        "Rekam medis (RME) kunjungan belum ada — buat RME sebelum menutup kunjungan (Fase 5 AC-3)"
      );
    }
    if (visit.medicalRecord.status !== MedicalRecordStatus.FINAL) {
      throw new BadRequestException(
        "RME belum final — selesaikan tagihan lalu finalisasi RME sebelum menutup kunjungan (Fase 6)"
      );
    }
    if (!visit.resume) {
      throw new BadRequestException(
        "Resume medis belum terbit — finalisasi RME terlebih dahulu sebelum menutup kunjungan (Fase 6 AC-2)"
      );
    }

    const resolved = await this.resolveActor(actor);
    const now = new Date();
    let appointmentStatusAfter: AppointmentStatus | null = null;
    let appointmentSkipped = false;
    await this.prisma.$transaction(async (tx: any) => {
      await tx.visit.update({
        where: { id: visitId },
        data: { endedAt: now, status: VisitStatus.DONE }
      });
      if (visit.appointmentId) {
        // [SA-SIMRS-0034 §3.7] Hanya janji IN_PROGRESS yang boleh ditutup menjadi
        // COMPLETED (+ queue DONE); janji CANCELLED/COMPLETED tetap apa adanya.
        const guarded = await tx.appointment.updateMany({
          where: { id: visit.appointmentId, status: AppointmentStatus.IN_PROGRESS },
          data: { status: AppointmentStatus.COMPLETED }
        });
        if (guarded.count === 1) {
          await tx.queueEntry.updateMany({
            where: { appointmentId: visit.appointmentId },
            data: { status: "DONE" }
          });
          appointmentStatusAfter = AppointmentStatus.COMPLETED;
        } else {
          const current = await tx.appointment.findUnique({
            where: { id: visit.appointmentId },
            select: { status: true }
          });
          appointmentStatusAfter = current?.status ?? null;
          appointmentSkipped = true;
        }
      }
    });

    await this.audit.create({
      actorId: resolved.actorId,
      action: AuditAction.VISIT_END,
      module: AuditModule.MEDICAL_RECORD,
      entity: "Visit",
      entityId: visitId,
      description: `Kunjungan ditutup via ${visit.closureType}`,
      metadata: {
        actorSub: resolved.actorSub,
        closureType: visit.closureType,
        invoiceStatus: visit.invoice?.status ?? null,
        guarantorCovered,
        rmeId: visit.medicalRecord.id,
        rmeStatus: visit.medicalRecord.status,
        resumeId: visit.resume.id,
        endedAt: now.toISOString(),
        appointmentStatusAfter,
        ...(appointmentSkipped ? { appointmentSkipped: true } : {})
      }
    });

    return this.get(visitId, actor);
  }
}

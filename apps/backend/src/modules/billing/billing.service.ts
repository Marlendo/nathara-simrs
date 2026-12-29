/**
 * @file billing.service.ts
 * @path apps/backend/src/modules/billing/billing.service.ts
 * @description Service bisnis billing: logika domain & Prisma. Billing & pembayaran: invoice, tagihan kunjungan, metode bayar.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { randomUUID } from "crypto";

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, AuditAction, MedicalRecordStatus } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { PaginationQueryDto, toSkipTake } from "../../common/pagination/pagination";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";
import { assertVisitOpen } from "../visit-closure/visit-open.util";

import { BillingListQueryDto } from "./dto/billing-list-query.dto";
import { InvoiceItemDto } from "./dto/create-invoice.dto";

type BillingActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;

function makeNumber() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const rand = randomUUID().slice(0, 8).toUpperCase();
  return `INV-${y}${m}${day}-${rand}`;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  private async ensurePatientProfile(userId: string) {
    const patient = await this.prisma.patient.findFirst({ where: { userId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Patient profile not found");
    return patient.id;
  }

  /**
   * [F2 / AC-3] Kasir mewarisi penjamin dari Visit. Penjamin ganda yang bertentangan DITOLAK.
   * NULL visit → NULL invoice → ditampilkan UMUM/MANDIRI (konsisten dua sisi).
   */
  private async resolveGuarantorId(visitGuarantorId: string | null, requested?: string) {
    if (requested && requested !== visitGuarantorId) {
      throw new BadRequestException("Penjamin invoice harus sama dengan penjamin kunjungan (tahap 2) — gunakan koreksi tercatat");
    }
    const guarantorId = requested ?? visitGuarantorId ?? null;
    if (guarantorId) {
      const guarantor = await this.prisma.guarantor.findUnique({ where: { id: guarantorId }, select: { id: true } });
      if (!guarantor) throw new NotFoundException("Penjamin tidak ditemukan");
    }
    return guarantorId;
  }

  async list(query: PaginationQueryDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: any = query.q
      ? {
          OR: [
            { number: { contains: query.q, mode: "insensitive" as const } },
            { visit: { patient: { name: { contains: query.q, mode: "insensitive" as const } } } },
            { visit: { patient: { mrn: { contains: query.q, mode: "insensitive" as const } } } },
            { visit: { doctor: { name: { contains: query.q, mode: "insensitive" as const } } } }
          ]
        }
      : undefined;

    const [total, data] = await Promise.all([
      this.prisma.billingInvoice.count({ where }),
      this.prisma.billingInvoice.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          visit: {
            select: {
              id: true,
              startedAt: true,
              patient: { select: { id: true, mrn: true, name: true } },
              doctor: { select: { id: true, code: true, name: true } }
            }
          },
          items: true,
          // [F2 / AC-3] Penjamin invoice (sama dengan visit; NULL = UMUM/MANDIRI).
          guarantor: { select: { id: true, code: true, name: true } }
        }
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async listMine(userId: string, query: BillingListQueryDto) {
    const patientId = await this.ensurePatientProfile(userId);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const baseWhere: Prisma.BillingInvoiceWhereInput = { visit: { patientId } };
    if (query.status) baseWhere.status = query.status;

    const where: Prisma.BillingInvoiceWhereInput = query.q
      ? {
          ...baseWhere,
          OR: [
            { number: { contains: query.q, mode: "insensitive" as const } },
            { visit: { doctor: { name: { contains: query.q, mode: "insensitive" as const } } } }
          ]
        }
      : baseWhere;

    const [total, data] = await Promise.all([
      this.prisma.billingInvoice.count({ where }),
      this.prisma.billingInvoice.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          visit: {
            select: {
              id: true,
              startedAt: true,
              patient: { select: { id: true, mrn: true, name: true } },
              doctor: { select: { id: true, code: true, name: true } }
            }
          },
          items: true,
          // [F2 / AC-3] Penjamin invoice (sama dengan visit; NULL = UMUM/MANDIRI).
          guarantor: { select: { id: true, code: true, name: true } }
        }
      })
    ]);
    return { data, meta: { page, limit, total } };
  }

  /**
   * [F6 / AC-1] Bukti terukur pembekuan jalur warisan: tabel masih ADA dan bisa
   * dibaca, tetapi tidak ada jalur tulis lagi. Trigger DB menolak INSERT/UPDATE/
   * DELETE; hitungan dipakai kasir untuk menampilkan status arsip.
   */
  async legacyStatus() {
    const [billing, items, payments] = await Promise.all([
      this.prisma.billing.count(),
      this.prisma.billingItemV2.count(),
      this.prisma.payment.count()
    ]);
    return {
      activePath: "BillingInvoice",
      archivedPaths: ["Billing", "BillingItemV2", "Payment"],
      writeBlocked: true,
      archivedRows: { billing, items, payments }
    };
  }

  async get(id: string) {
    const inv = await this.prisma.billingInvoice.findUnique({
      where: { id },
      include: {
        visit: {
          include: {
            patient: { select: { id: true, mrn: true, name: true } },
            doctor: { select: { id: true, code: true, name: true } }
          }
        },
        items: true,
        // [F2 / AC-3] Penjamin invoice tampil di detail tagihan kasir.
        guarantor: { select: { id: true, code: true, name: true } }
      }
    });
    if (!inv) throw new NotFoundException("Invoice not found");
    return inv;
  }

  /**
   * [D3 / F-01] Opsi kunjungan yang masih bisa ditagih: terbuka + belum ber-invoice,
   * tenant RS sesi untuk principal internal; ADMIN_SSO lintas RS. Tanpa field klinis.
   */
  async visitOptions(query: PaginationQueryDto, actor?: BillingActor) {
    const tenant = requireTenantHospitalId(actor);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.VisitWhereInput = {
      ...(tenant ? { hospitalId: tenant } : {}),
      endedAt: null,
      invoice: { is: null },
      ...(query.q
        ? {
            OR: [
              { patient: { name: { contains: query.q, mode: "insensitive" as const } } },
              { patient: { mrn: { contains: query.q, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };
    const select = {
      id: true,
      startedAt: true,
      patient: { select: { id: true, mrn: true, name: true } },
      doctor: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } }
    } satisfies Prisma.VisitSelect;

    const [total, data] = await Promise.all([
      this.prisma.visit.count({ where }),
      this.prisma.visit.findMany({ where, skip, take, orderBy: { startedAt: "desc" }, select })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async create(
    actorId: string | undefined,
    visitId: string,
    items?: InvoiceItemDto[],
    requestedGuarantorId?: string,
    actor?: BillingActor
  ) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findUnique({ where: { id: visitId } });
    // [F-01] Internal lintas RS = 404 (tidak membocorkan keberadaan kunjungan RS lain).
    if (!visit || (tenant && visit.hospitalId !== tenant)) throw new NotFoundException("Visit not found");
    // [F5 / AC-4] Kunjungan tertutup menolak tagihan baru.
    await assertVisitOpen(this.prisma, visitId);

    const existing = await this.prisma.billingInvoice.findUnique({ where: { visitId } });
    if (existing) throw new BadRequestException("Invoice already exists for this visit");

    // [F6 / AC-3] Ikatan kasir↔RME (putusan §9.5): RME HARUS ada lebih dulu
    // (DRAFT/IN_PROGRESS); tagihan dibayar; baru RME boleh FINAL. RME yang sudah
    // FINAL/ARCHIVED menolak tagihan BARU agar tidak ada tagihan menggantung.
    const rme = await this.prisma.medicalRecord.findUnique({
      where: { visitId },
      select: { id: true, status: true }
    });
    if (!rme) {
      throw new BadRequestException("RME kunjungan belum ada — buat RME sebelum membuat tagihan (Fase 6)");
    }
    if (rme.status === MedicalRecordStatus.FINAL || rme.status === MedicalRecordStatus.ARCHIVED) {
      throw new BadRequestException(
        "RME sudah final — tagihan baru tidak dibuat; selesaikan tagihan sebelum finalisasi RME (Fase 6)"
      );
    }

    // [F2 / AC-3] Satu penjamin saja: diwariskan dari Visit, beda = 400.
    const guarantorId = await this.resolveGuarantorId(visit.guarantorId, requestedGuarantorId);

    const prepared = (items ?? []).map((i) => ({
      name: i.name,
      qty: i.qty,
      price: i.price,
      subtotal: i.qty * i.price
    }));
    const total = prepared.reduce((sum, i) => sum + i.subtotal, 0);

    const invoice = await this.prisma.billingInvoice.create({
      data: {
        visitId,
        number: makeNumber(),
        status: "UNPAID",
        total,
        guarantorId,
        items: prepared.length ? { create: prepared } : undefined
      },
      include: { items: true }
    });

    await this.audit.create({
      actorId,
      action: AuditAction.OTHER,
      entity: "BillingInvoice",
      entityId: invoice.id,
      metadata: {
        number: invoice.number,
        total: invoice.total,
        guarantorId,
        rmeStatus: rme.status,
        hospitalId: visit.hospitalId,
        crossHospital: tenant === null
      }
    });
    return this.get(invoice.id);
  }

  async markPaid(actorId: string | undefined, id: string) {
    const invoice = await this.get(id);
    if (invoice.status === "PAID") return invoice;
    await this.prisma.billingInvoice.update({ where: { id }, data: { status: "PAID" } });
    await this.audit.create({ actorId, action: "paid", entity: "BillingInvoice", entityId: id });
    return this.get(id);
  }
}


/**
 * @file guarantors.service.ts
 * @path apps/backend/src/modules/guarantors/guarantors.service.ts
 * @description [F2 / AC-1, AC-4] Master Penjamin: CRUD minimal + agregat pendapatan per penjamin.
 * - Master = kode + nama; jenis/kontrak & integrasi eksternal DITAHAN (§8 celah 10).
 * - Penjamin ≠ PaymentMethod: BPJS/INSURANCE tetap metode bayar (FK tak diubah).
 * - NOL seed demo: tidak ada penjamin bawaan; NULL ditampilkan sebagai UMUM/MANDIRI di API/FE.
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, Prisma } from "@prisma/client";

import { toSkipTake } from "../../common/pagination/pagination";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import { CreateGuarantorDto, ListGuarantorsDto, UpdateGuarantorDto } from "./dto/guarantor.dto";

export type F2Actor = { sub: string; localUserId?: string };

@Injectable()
export class GuarantorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  async list(query: ListGuarantorsDto) {
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.GuarantorWhereInput = { hospitalId: query.hospitalId ?? this.hospitalContext.getDefaultHospitalId() };
    if (query.q) {
      where.OR = [
        { code: { contains: query.q, mode: "insensitive" } },
        { name: { contains: query.q, mode: "insensitive" } }
      ];
    }

    const [total, data] = await Promise.all([
      this.prisma.guarantor.count({ where }),
      this.prisma.guarantor.findMany({ where, skip, take, orderBy: { createdAt: "desc" } })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async get(id: string) {
    const guarantor = await this.prisma.guarantor.findUnique({ where: { id } });
    if (!guarantor) throw new NotFoundException("Penjamin tidak ditemukan");
    return guarantor;
  }

  async create(actor: F2Actor, input: CreateGuarantorDto) {
    const hospitalId = input.hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
    if (!hospital) throw new NotFoundException("Hospital tidak ditemukan");

    try {
      const guarantor = await this.prisma.guarantor.create({
        data: { code: input.code.trim(), name: input.name.trim(), hospitalId }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.OTHER,
        entity: "Guarantor",
        entityId: guarantor.id,
        description: "Master penjamin dibuat",
        metadata: { actorSub: actor.sub, code: guarantor.code }
      });
      return guarantor;
    } catch (error) {
      this.ensureUniqueCode(error);
      throw error;
    }
  }

  async update(actor: F2Actor, id: string, input: UpdateGuarantorDto) {
    await this.get(id);
    try {
      const guarantor = await this.prisma.guarantor.update({
        where: { id },
        data: {
          code: input.code?.trim(),
          name: input.name?.trim(),
          hospitalId: input.hospitalId
        }
      });
      await this.audit.create({
        actorId: actor.localUserId,
        action: AuditAction.OTHER,
        entity: "Guarantor",
        entityId: id,
        description: "Master penjamin diperbarui",
        metadata: { actorSub: actor.sub }
      });
      return guarantor;
    } catch (error) {
      this.ensureUniqueCode(error);
      throw error;
    }
  }

  async remove(actor: F2Actor, id: string) {
    await this.get(id);
    const [visits, invoices] = await Promise.all([
      this.prisma.visit.count({ where: { guarantorId: id } }),
      this.prisma.billingInvoice.count({ where: { guarantorId: id } })
    ]);
    if (visits > 0 || invoices > 0) {
      throw new ConflictException("Penjamin masih dipakai kunjungan/tagihan — hapus bukan operasi aditif, gunakan koreksi tercatat");
    }
    await this.prisma.guarantor.delete({ where: { id } });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.OTHER,
      entity: "Guarantor",
      entityId: id,
      description: "Master penjamin dihapus",
      metadata: { actorSub: actor.sub }
    });
    return { id };
  }

  private ensureUniqueCode(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictException("Kode penjamin sudah digunakan di rumah sakit ini");
    }
  }
}

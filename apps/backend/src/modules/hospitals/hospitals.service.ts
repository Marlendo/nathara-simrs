/**
 * @file hospitals.service.ts
 * @path apps/backend/src/modules/hospitals/hospitals.service.ts
 * @description Service bisnis hospitals: logika domain & Prisma. Manajemen RS
 *   (SA-SIMRS-0021 Batch 2 item B): create + update transaksional dengan audit
 *   actorId = User.id lokal. `settings` internal TIDAK pernah dikembalikan ke list.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus, Prisma } from "@prisma/client";

import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { ensureHospitalRoleDefaults } from "../../shared/hospital-role/hospital-role.defaults";
import { PrismaService } from "../../shared/prisma/prisma.service";

import { CreateHospitalDto } from "./dto/create-hospital.dto";
import { UpdateHospitalDto } from "./dto/update-hospital.dto";

/** Kolom aman — `settings` (konfigurasi internal) sengaja TIDAK ikut. */
const HOSPITAL_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  email: true,
  logoUrl: true,
  status: true,
  createdAt: true,
  updatedAt: true
} as const;

function isDuplicateCode(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

@Injectable()
export class HospitalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  async list() {
    return this.prisma.hospital.findMany({
      orderBy: { name: "asc" },
      select: HOSPITAL_SELECT
    });
  }

  async get(id: string) {
    const hospital = await this.prisma.hospital.findUnique({ where: { id }, select: HOSPITAL_SELECT });
    if (!hospital) throw new NotFoundException("Hospital not found");
    return hospital;
  }

  async getDefault() {
    const hospital = await this.prisma.hospital.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: HOSPITAL_SELECT
    });
    if (!hospital) throw new NotFoundException("No hospital configured");
    return hospital;
  }

  /** POST /v1/hospitals — code unik (trim + UPPERCASE), audit transaksional. */
  async create(actorId: string | undefined, dto: CreateHospitalDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.hospital.findUnique({ where: { code } });
    if (existing) throw new ConflictException("Kode RS sudah dipakai");

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const hospital = await tx.hospital.create({
          data: {
            code,
            name: dto.name.trim(),
            address: dto.address.trim(),
            phone: dto.phone.trim(),
            email: dto.email.trim(),
            ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
            status: dto.status ?? "ACTIVE"
          },
          select: HOSPITAL_SELECT
        });
        // [SA-SIMRS-0024] RS baru langsung punya semua peran non-reserved tersedia.
        // Satu transaksi dengan create + audit; reserved tidak pernah diprovision.
        await ensureHospitalRoleDefaults(tx, hospital.id, actorId ?? null);
        await tx.auditLog.create({
          data: {
            action: AuditAction.SETTING_UPDATE,
            module: AuditModule.HOSPITAL,
            entity: "Hospital",
            entityId: hospital.id,
            actorId: actorId ?? null,
            status: AuditStatus.SUCCESS,
            metadata: { op: "create", code } as Prisma.InputJsonValue
          }
        });
        return hospital;
      });
      // B-T11: DB semula kosong → cache default RS harus segar tanpa restart.
      await this.hospitalContext.refreshDefaultHospital();
      return created;
    } catch (error) {
      if (isDuplicateCode(error)) throw new ConflictException("Kode RS sudah dipakai");
      throw error;
    }
  }

  /** PATCH /v1/hospitals/:id — `code` tidak dapat diubah (DTO sudah melarang). */
  async update(actorId: string | undefined, id: string, dto: UpdateHospitalDto) {
    const current = await this.get(id);
    const fields = Object.keys(dto);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.hospital.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.address !== undefined ? { address: dto.address.trim() } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
            ...(dto.email !== undefined ? { email: dto.email.trim() } : {}),
            ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {})
          },
          select: HOSPITAL_SELECT
        });
        await tx.auditLog.create({
          data: {
            action: AuditAction.SETTING_UPDATE,
            module: AuditModule.HOSPITAL,
            entity: "Hospital",
            entityId: current.id,
            actorId: actorId ?? null,
            status: AuditStatus.SUCCESS,
            metadata: { op: "update", fields } as Prisma.InputJsonValue
          }
        });
        return updated;
      });
    } catch (error) {
      if (isDuplicateCode(error)) throw new ConflictException("Kode RS sudah dipakai");
      throw error;
    }
  }
}

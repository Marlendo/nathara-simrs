/**
 * @file beds.service.ts
 * @path apps/backend/src/modules/beds/beds.service.ts
 * @description [F1 / OPSI B] Master Bed: CRUD + status hunian turunan (AC-R1, AC-R2).
 * Status = NON_AKTIF | TERISI | KOSONG. Penempatan dikelola modul occupancies (atomik).
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { F1Actor } from "../rooms/rooms.service";

import { CreateBedDto, UpdateBedDto } from "./dto/bed.dto";

@Injectable()
export class BedsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  private view(bed: {
    id: string;
    code: string;
    roomId: string;
    isActive: boolean;
    currentVisitId: string | null;
    createdAt: Date;
    updatedAt: Date;
    room: { id: string; code: string; name: string };
  }) {
    return {
      ...bed,
      status: !bed.isActive ? "NON_AKTIF" : bed.currentVisitId ? "TERISI" : "KOSONG"
    };
  }

  async list(roomId?: string, isActive?: boolean) {
    const beds = await this.prisma.bed.findMany({
      where: { ...(roomId ? { roomId } : {}), ...(isActive !== undefined ? { isActive } : {}) },
      orderBy: [{ roomId: "asc" }, { code: "asc" }],
      include: { room: { select: { id: true, code: true, name: true } } }
    });
    return beds.map((bed) => this.view(bed));
  }

  async get(id: string) {
    const bed = await this.prisma.bed.findUnique({
      where: { id },
      include: { room: { select: { id: true, code: true, name: true } } }
    });
    if (!bed) throw new NotFoundException("Bed not found");
    return this.view(bed);
  }

  async create(actor: F1Actor, input: CreateBedDto) {
    const room = await this.prisma.room.findUnique({ where: { id: input.roomId }, select: { id: true } });
    if (!room) throw new NotFoundException("Room not found");
    const bed = await this.prisma.bed.create({
      data: { code: input.code.trim(), roomId: input.roomId, isActive: input.isActive ?? true }
    });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Bed", entityId: bed.id,
      description: "Master bed dibuat", metadata: { actorSub: actor.sub, code: bed.code, roomId: bed.roomId }
    });
    return this.get(bed.id);
  }

  async update(actor: F1Actor, id: string, input: UpdateBedDto) {
    const bed = await this.get(id);
    if (input.roomId && input.roomId !== bed.roomId) {
      const room = await this.prisma.room.findUnique({ where: { id: input.roomId }, select: { id: true } });
      if (!room) throw new NotFoundException("Room not found");
      if (bed.currentVisitId) {
        throw new ConflictException("Bed sedang terisi — pindahkan/keluarkan hunian sebelum memindah bed antar ruang");
      }
    }
    if (input.isActive === false && bed.currentVisitId) {
      throw new ConflictException("Bed sedang terisi — lepaskan hunian sebelum menonaktifkan bed");
    }
    await this.prisma.bed.update({
      where: { id },
      data: { code: input.code?.trim(), roomId: input.roomId, isActive: input.isActive }
    });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Bed", entityId: id,
      description: "Master bed diperbarui", metadata: { actorSub: actor.sub }
    });
    return this.get(id);
  }

  async remove(actor: F1Actor, id: string) {
    const bed = await this.get(id);
    if (bed.currentVisitId) throw new ConflictException("Bed sedang terisi — lepaskan hunian terlebih dahulu");
    const historyCount = await this.prisma.bedOccupancy.count({ where: { bedId: id } });
    if (historyCount > 0) {
      throw new ConflictException("Bed memiliki riwayat hunian — gunakan isActive=false (non-aktif), jangan hapus");
    }
    await this.prisma.bed.delete({ where: { id } });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Bed", entityId: id,
      description: "Master bed dihapus", metadata: { actorSub: actor.sub, code: bed.code }
    });
    return { id };
  }
}

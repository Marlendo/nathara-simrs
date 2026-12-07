/**
 * @file rooms.service.ts
 * @path apps/backend/src/modules/rooms/rooms.service.ts
 * @description [F1 / OPSI B] Master Ruang: CRUD + kapasitas TURUNAN dari bed aktif (AC-R1).
 * Kapasitas = jumlah bed aktif; terisi = bed aktif dengan hunian aktif; kosong = selisihnya.
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction } from "@prisma/client";

import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import { CreateRoomDto, UpdateRoomDto } from "./dto/room.dto";

export type F1Actor = { sub: string; localUserId?: string };

@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly hospitalContext: HospitalContextService
  ) {}

  private summarize(beds: { isActive: boolean; currentVisitId: string | null }[]) {
    const active = beds.filter((b) => b.isActive);
    const occupied = active.filter((b) => b.currentVisitId !== null).length;
    return {
      capacity: active.length,
      occupied,
      available: active.length - occupied,
      beds: beds.map((b) => ({
        ...b,
        status: !b.isActive ? "NON_AKTIF" : b.currentVisitId ? "TERISI" : "KOSONG"
      }))
    };
  }

  async list(hospitalId?: string) {
    const scope = hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    const rooms = await this.prisma.room.findMany({
      where: { hospitalId: scope },
      orderBy: { createdAt: "desc" },
      include: { beds: { select: { id: true, code: true, isActive: true, currentVisitId: true } } }
    });
    return rooms.map((room) => {
      const { beds, ...rest } = room;
      return { ...rest, ...this.summarize(beds) };
    });
  }

  async get(id: string) {
    const room = await this.prisma.room.findUnique({
      where: { id },
      include: { beds: { select: { id: true, code: true, isActive: true, currentVisitId: true } } }
    });
    if (!room) throw new NotFoundException("Room not found");
    const { beds, ...rest } = room;
    return { ...rest, ...this.summarize(beds) };
  }

  async create(actor: F1Actor, input: CreateRoomDto) {
    const hospitalId = input.hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    const hospital = await this.prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
    if (!hospital) throw new NotFoundException("Hospital not found");

    const room = await this.prisma.room.create({
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        description: input.description,
        hospitalId,
        isActive: input.isActive ?? true
      }
    });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Room", entityId: room.id,
      description: "Master ruang dibuat", metadata: { actorSub: actor.sub, code: room.code }
    });
    return this.get(room.id);
  }

  async update(actor: F1Actor, id: string, input: UpdateRoomDto) {
    await this.get(id);
    await this.prisma.room.update({
      where: { id },
      data: {
        code: input.code?.trim(),
        name: input.name?.trim(),
        description: input.description,
        isActive: input.isActive
      }
    });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Room", entityId: id,
      description: "Master ruang diperbarui", metadata: { actorSub: actor.sub }
    });
    return this.get(id);
  }

  async remove(actor: F1Actor, id: string) {
    const room = await this.get(id);
    if (room.beds.length > 0) {
      throw new ConflictException("Ruang masih memiliki bed — hapus/pindahkan bed terlebih dahulu");
    }
    await this.prisma.room.delete({ where: { id } });
    await this.audit.create({
      actorId: actor.localUserId, action: AuditAction.OTHER, entity: "Room", entityId: id,
      description: "Master ruang dihapus", metadata: { actorSub: actor.sub, code: room.code }
    });
    return { id };
  }
}

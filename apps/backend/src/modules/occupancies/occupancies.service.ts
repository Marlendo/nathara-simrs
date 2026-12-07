/**
 * @file occupancies.service.ts
 * @path apps/backend/src/modules/occupancies/occupancies.service.ts
 * @description [F1 / AMANDEMEN OPSI B] Hunian bed PENUH: masuk / pindah / keluar ATOMIK.
 * - 1 bed aktif = ≤1 hunian aktif (Bed.currentVisitId UNIQUE) → NOL double-booking.
 * - 1 Visit = ≤1 bed aktif (unique di Bed.currentVisitId) → pindah bukan tambah.
 * - Tolak bed TERISI / non-aktif / ruang penuh → 400/409 + pesan jelas (AC-R3).
 * - Setiap transisi tercatat di audit (siapa + kapan + bed lama→baru) (AC-R4).
 * Baris "Bed" dikunci SELECT … FOR UPDATE di dalam transaksi untuk serialisasi konkuren.
 */

import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, AuditModule, Prisma, VisitJalur } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { F1Actor } from "../rooms/rooms.service";

import { CheckInDto, CheckOutDto, ListOccupanciesDto, TransferDto } from "./dto/occupancy.dto";

type Tx = Prisma.TransactionClient;

@Injectable()
export class OccupanciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  /** Kunci baris bed (urutan terurut = hindari deadlock saat pindah 2 bed). */
  private async lockBeds(tx: Tx, ids: string[]): Promise<void> {
    for (const id of [...new Set(ids)].sort()) {
      await tx.$queryRaw`SELECT "id" FROM "Bed" WHERE "id" = ${id} FOR UPDATE`;
    }
  }

  private async assertRanapVisit(visitId: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      select: { id: true, jalur: true }
    });
    if (!visit) throw new NotFoundException("Visit not found");
    if (visit.jalur !== VisitJalur.RANAP) {
      throw new BadRequestException("Penempatan bed hanya untuk Visit RANAP");
    }
    const admission = await this.prisma.inpatientAdmission.findUnique({
      where: { visitId },
      select: { id: true }
    });
    if (!admission) throw new BadRequestException("Admisi Ranap belum ada untuk visit ini");
    return visit;
  }

  /** Ruang penuh = tidak ada bed aktif yang kosong (kapasitas = turunan bed aktif). */
  private async assertRoomHasCapacity(tx: Tx, roomId: string): Promise<void> {
    const available = await tx.bed.count({ where: { roomId, isActive: true, currentVisitId: null } });
    if (available === 0) {
      throw new ConflictException("Ruang penuh (over-capacity) — tidak ada bed aktif yang kosong");
    }
  }

  private async assertBedAssignable(tx: Tx, bedId: string, visitId: string) {
    const bed = await tx.bed.findUnique({
      where: { id: bedId },
      select: { id: true, code: true, roomId: true, isActive: true, currentVisitId: true }
    });
    if (!bed) throw new NotFoundException("Bed not found");
    if (!bed.isActive) throw new ConflictException(`Bed ${bed.code} non-aktif — tidak dapat ditempati`);
    if (bed.currentVisitId && bed.currentVisitId !== visitId) {
      throw new ConflictException(`Bed ${bed.code} sedang terisi — pilih bed kosong`);
    }
    await this.assertRoomHasCapacity(tx, bed.roomId);
    return bed;
  }

  async list(query: ListOccupanciesDto) {
    const active = query.active === undefined ? undefined : query.active === "true";
    const rows = await this.prisma.bedOccupancy.findMany({
      where: {
        ...(query.visitId ? { visitId: query.visitId } : {}),
        ...(active !== undefined ? { endedAt: active ? null : { not: null } } : {}),
        ...(query.roomId ? { bed: { roomId: query.roomId } } : {})
      },
      orderBy: { startedAt: "desc" },
      include: {
        bed: { select: { id: true, code: true, isActive: true, roomId: true, room: { select: { id: true, code: true, name: true } } } },
        visit: { select: { id: true, jalur: true, patient: { select: { id: true, mrn: true, name: true } } } }
      }
    });
    return rows.map((row) => ({
      ...row,
      status: row.endedAt === null ? "TERISI" : "SELESAI"
    }));
  }

  /** Daftar status hunian per ruang: TERISI / KOSONG / NON_AKTIF + kapasitas turunan (AC-R2). */
  async roomStatus(roomId: string) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: {
        beds: {
          orderBy: { code: "asc" },
          include: { currentVisit: { select: { id: true, patient: { select: { id: true, mrn: true, name: true } } } } }
        }
      }
    });
    if (!room) throw new NotFoundException("Room not found");
    const beds = room.beds.map((bed) => ({
      id: bed.id,
      code: bed.code,
      isActive: bed.isActive,
      status: !bed.isActive ? "NON_AKTIF" : bed.currentVisit ? "TERISI" : "KOSONG",
      visit: bed.currentVisit
    }));
    const capacity = room.beds.filter((b) => b.isActive).length;
    const occupied = room.beds.filter((b) => b.isActive && b.currentVisitId).length;
    return {
      room: { id: room.id, code: room.code, name: room.name, hospitalId: room.hospitalId },
      capacity,
      occupied,
      available: capacity - occupied,
      beds
    };
  }

  /** MASUK: bed kosong → TERISI. Atomik + audit BED_ASSIGN. */
  async checkIn(actor: F1Actor, dto: CheckInDto) {
    await this.assertRanapVisit(dto.visitId);

    const already = await this.prisma.bed.findFirst({
      where: { currentVisitId: dto.visitId },
      select: { id: true, code: true }
    });
    if (already) {
      throw new ConflictException(`Visit sudah menempati bed ${already.code} — gunakan pindah bed`);
    }

    const occupancy = await this.prisma.$transaction(async (tx) => {
      await this.lockBeds(tx, [dto.bedId]);
      await this.assertBedAssignable(tx, dto.bedId, dto.visitId);
      const created = await tx.bedOccupancy.create({
        data: { bedId: dto.bedId, visitId: dto.visitId, startedAt: new Date() }
      });
      await tx.bed.update({ where: { id: dto.bedId }, data: { currentVisitId: dto.visitId } });
      return created;
    });

    const bed = await this.prisma.bed.findUnique({
      where: { id: dto.bedId },
      select: { code: true, roomId: true }
    });
    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.BED_ASSIGN,
      module: AuditModule.PATIENT,
      entity: "BedOccupancy",
      entityId: occupancy.id,
      description: `Masuk hunian: bed ${bed?.code ?? dto.bedId}`,
      metadata: { actorSub: actor.sub, visitId: dto.visitId, toBedId: dto.bedId, at: occupancy.startedAt }
    });
    return occupancy;
  }

  /** PINDAH: bed lama → KOSONG + bed baru → TERISI dalam SATU transaksi + audit BED_TRANSFER. */
  async transfer(actor: F1Actor, dto: TransferDto) {
    await this.assertRanapVisit(dto.visitId);
    if (dto.fromBedId && dto.fromBedId === dto.toBedId) {
      throw new BadRequestException("Bed tujuan harus berbeda dari bed asal");
    }

    const fromBedId =
      dto.fromBedId ??
      (
        await this.prisma.bedOccupancy.findFirst({
          where: { visitId: dto.visitId, endedAt: null },
          orderBy: { startedAt: "desc" },
          select: { bedId: true }
        })
      )?.bedId;
    if (!fromBedId) throw new ConflictException("Visit tidak memiliki hunian aktif untuk dipindah");

    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockBeds(tx, [fromBedId, dto.toBedId]);

      const fromBed = await tx.bed.findUnique({
        where: { id: fromBedId },
        select: { id: true, code: true, currentVisitId: true }
      });
      if (!fromBed) throw new NotFoundException("Bed asal tidak ditemukan");
      if (fromBed.currentVisitId !== dto.visitId) {
        throw new ConflictException(`Bed asal ${fromBed.code} tidak ditempati visit ini`);
      }
      const toBed = await this.assertBedAssignable(tx, dto.toBedId, dto.visitId);

      const active = await tx.bedOccupancy.findFirst({
        where: { visitId: dto.visitId, bedId: fromBedId, endedAt: null },
        orderBy: { startedAt: "desc" },
        select: { id: true }
      });
      if (!active) throw new ConflictException("Riwayat hunian aktif tidak ditemukan — penempatan dibatalkan");

      const now = new Date();
      await tx.bedOccupancy.update({ where: { id: active.id }, data: { endedAt: now } });
      await tx.bed.update({ where: { id: fromBedId }, data: { currentVisitId: null } });
      await tx.bed.update({ where: { id: toBed.id }, data: { currentVisitId: dto.visitId } });
      const created = await tx.bedOccupancy.create({
        data: { bedId: toBed.id, visitId: dto.visitId, fromBedId, startedAt: now }
      });
      return { created, fromCode: fromBed.code, toCode: toBed.code };
    });

    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.BED_TRANSFER,
      module: AuditModule.PATIENT,
      entity: "BedOccupancy",
      entityId: result.created.id,
      description: `Pindah hunian: ${result.fromCode} → ${result.toCode}`,
      metadata: {
        actorSub: actor.sub,
        visitId: dto.visitId,
        fromBedId,
        toBedId: dto.toBedId,
        at: result.created.startedAt
      }
    });
    return result.created;
  }

  /** KELUAR: lepas hunian → bed KOSONG + endedAt tercatat. Audit BED_RELEASE. */
  async checkOut(actor: F1Actor, dto: CheckOutDto) {
    const active = await this.prisma.bedOccupancy.findFirst({
      where: { visitId: dto.visitId, endedAt: null },
      orderBy: { startedAt: "desc" },
      select: { id: true, bedId: true }
    });
    if (!active) throw new ConflictException("Visit tidak memiliki hunian aktif");

    const occupancy = await this.prisma.$transaction(async (tx) => {
      await this.lockBeds(tx, [active.bedId]);
      const bed = await tx.bed.findUnique({
        where: { id: active.bedId },
        select: { id: true, code: true, currentVisitId: true }
      });
      if (!bed || bed.currentVisitId !== dto.visitId) {
        throw new ConflictException("Hunian sudah berubah — muat ulang dan ulangi keluar bed");
      }
      const ended = await tx.bedOccupancy.update({
        where: { id: active.id },
        data: { endedAt: new Date() }
      });
      await tx.bed.update({ where: { id: active.bedId }, data: { currentVisitId: null } });
      return { ended, code: bed.code };
    });

    await this.audit.create({
      actorId: actor.localUserId,
      action: AuditAction.BED_RELEASE,
      module: AuditModule.PATIENT,
      entity: "BedOccupancy",
      entityId: occupancy.ended.id,
      description: `Keluar hunian: bed ${occupancy.code}`,
      metadata: {
        actorSub: actor.sub,
        visitId: dto.visitId,
        fromBedId: active.bedId,
        at: occupancy.ended.endedAt
      }
    });
    return occupancy.ended;
  }
}

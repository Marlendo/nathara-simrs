/**
 * @file doctors.service.ts
 * @path apps/backend/src/modules/doctors/doctors.service.ts
 * @description Service bisnis doctors: kode otomatis global `DR`+3 digit (D1),
 *   filter departemen satu RS sesi internal (L1), konflik kode update → 409.
 */

import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, Prisma } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { toSkipTake } from "../../common/pagination/pagination";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";

import { CreateDoctorDto } from "./dto/create-doctor.dto";
import { ListDoctorsDto } from "./dto/list-doctors.dto";
import { UpdateDoctorDto } from "./dto/update-doctor.dto";

const DOCTOR_CODE_PREFIX = "DR";
const DOCTOR_CODE_SUFFIX = /^DR(\d+)$/;
const DOCTOR_LOCK_KEY = "doctor-code";

type DoctorActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "localUserId">;

function isP2002(error: unknown): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === "P2002";
}

@Injectable()
export class DoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService
  ) {}

  async list(query: ListDoctorsDto, actor?: DoctorActor) {
    const tenant = requireTenantHospitalId(actor);
    // L1: departmentId filter dibatasi ke departemen milik RS sesi internal.
    if (query.departmentId && tenant) {
      const dept = await this.prisma.department.findFirst({
        where: { id: query.departmentId, hospitalId: tenant },
        select: { id: true }
      });
      if (!dept) throw new NotFoundException("Department not found");
    }
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    // Dokter departmentId=NULL belum terikat RS mana pun (carve-out R1 sec_0061/sec_0064):
    // ikut tampil pada filter departemen RS sesi mana pun; pengikatan terjadi saat dipakai
    // lewat resolveDoctorDepartmentId. Dokter berdepartemen RS lain tetap tersaring oleh L1.
    // ADMIN_SSO (tenant=null): perilaku list lama tidak berubah.
    const and: Prisma.DoctorWhereInput[] = [];
    if (query.departmentId) {
      and.push(
        tenant
          ? { OR: [{ departmentId: query.departmentId }, { departmentId: null }] }
          : { departmentId: query.departmentId }
      );
    }
    if (query.q) {
      and.push({
        OR: [
          { name: { contains: query.q, mode: "insensitive" as const } },
          { code: { contains: query.q, mode: "insensitive" as const } },
          { specialty: { contains: query.q, mode: "insensitive" as const } }
        ]
      });
    }
    const where: Prisma.DoctorWhereInput = and.length ? { AND: and } : {};
    const [total, data] = await Promise.all([
      this.prisma.doctor.count({ where }),
      this.prisma.doctor.findMany({ where, skip, take, orderBy: { createdAt: "desc" } })
    ]);
    return { data, meta: { page, limit, total } };
  }

  async get(id: string) {
    const doctor = await this.prisma.doctor.findUnique({ where: { id } });
    if (!doctor) throw new NotFoundException("Doctor not found");
    return doctor;
  }

  /** Kandidat berikutnya dari suffix maksimum berpola; naik bila tabrakan. */
  private async nextCode(tx: Prisma.TransactionClient): Promise<string> {
    const rows = await tx.doctor.findMany({ select: { code: true } });
    let maxSuffix = 0;
    for (const row of rows) {
      const match = DOCTOR_CODE_SUFFIX.exec(row.code);
      if (match) maxSuffix = Math.max(maxSuffix, Number(match[1]));
    }
    let candidate = maxSuffix + 1;
    while (true) {
      const code = `${DOCTOR_CODE_PREFIX}${String(candidate).padStart(3, "0")}`;
      const clash = await tx.doctor.findUnique({ where: { code }, select: { id: true } });
      if (!clash) return code;
      candidate += 1;
    }
  }

  async create(actorId: string | undefined, input: CreateDoctorDto) {
    try {
      const doctor = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${DOCTOR_LOCK_KEY}))`;
        const code = await this.nextCode(tx);
        return tx.doctor.create({
          data: { code, name: input.name, specialty: input.specialty, phone: input.phone }
        });
      });
      await this.audit.create({
        actorId,
        action: AuditAction.OTHER,
        entity: "Doctor",
        entityId: doctor.id,
        metadata: { code: doctor.code }
      });
      return doctor;
    } catch (error) {
      if (isP2002(error)) throw new ConflictException("Kode dokter sudah dipakai");
      throw error;
    }
  }

  async update(actorId: string | undefined, id: string, input: UpdateDoctorDto) {
    await this.get(id);
    try {
      const doctor = await this.prisma.doctor.update({
        where: { id },
        data: { code: input.code, name: input.name, specialty: input.specialty, phone: input.phone }
      });
      await this.audit.create({ actorId, action: AuditAction.OTHER, entity: "Doctor", entityId: id });
      return doctor;
    } catch (error) {
      if (isP2002(error)) throw new ConflictException("Kode dokter sudah dipakai");
      throw error;
    }
  }

  async remove(actorId: string | undefined, id: string) {
    await this.get(id);
    await this.prisma.doctor.delete({ where: { id } });
    await this.audit.create({ actorId, action: AuditAction.OTHER, entity: "Doctor", entityId: id });
    return { id };
  }
}

/**
 * @file departments.service.ts
 * @path apps/backend/src/modules/departments/departments.service.ts
 * @description Service bisnis departments: logika domain & Prisma. Departemen/poli rumah sakit per institusi.
 *   [SA-SIMRS-0035] Tenant sesi fail-closed (`requireTenantHospitalId`), hitungan anggota,
 *   endpoint anggota/kandidat khusus dengan eligibility rantai `resolveDoctorDepartmentId`
 *   (util existing TIDAK diubah) + cek `Doctor.userId → User.hospitalId` (Low-1).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, Prisma } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { toSkipTake } from "../../common/pagination/pagination";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";
import {
  CROSS_HOSPITAL_DOCTOR_MESSAGE,
  resolveDoctorDepartmentId
} from "../doctors/doctor-department.util";

type DepartmentActor = Pick<JwtPayload, "principalKind" | "hospitalId">;
type MemberType = "doctor" | "staff";

const DEPARTMENT_INCLUDE = {
  _count: { select: { doctors: true, users: true } }
} as const;

/** Eksklusi yang sama dengan `UsersService.listHospitalStaffForInternal` (tanpa email/PHI). */
const STAFF_EXCLUSION: Prisma.UserWhereInput[] = [
  { roles: { some: { role: { key: { in: ["SYSTEM_ADMIN", "ADMIN"] } } } } },
  { roles: { some: { role: { key: "PATIENT" } } } }
];

const STAFF_SELECT = {
  id: true,
  name: true,
  departmentId: true,
  roles: { select: { role: { select: { key: true } } } }
} as const;

const DOCTOR_SELECT = {
  id: true,
  code: true,
  name: true,
  departmentId: true,
  userId: true
} as const;

function parseMemberType(type: string): MemberType {
  if (type !== "doctor" && type !== "staff") {
    throw new BadRequestException("Tipe anggota tidak valid — gunakan doctor atau staff");
  }
  return type;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hospitalContext: HospitalContextService,
    private readonly audit: AuditLogsService
  ) {}

  /** Departemen wajib milik RS sesi internal (404 lintas); ADMIN_SSO memakai RS departemen target. */
  private async targetDepartment(actor?: DepartmentActor | null, id?: string) {
    const tenant = requireTenantHospitalId(actor);
    const dept = tenant
      ? await this.prisma.department.findFirst({ where: { id, hospitalId: tenant } })
      : await this.prisma.department.findUnique({ where: { id } });
    if (!dept) throw new NotFoundException("Department not found");
    return { dept, tenant, targetHospitalId: tenant ?? dept.hospitalId };
  }

  /** Rantai kanonis existing + Low-1: dokter tertaut user RS lain tidak eligible. */
  private async assertDoctorEligible(doctorId: string, targetHospitalId: string) {
    const doctor = await this.prisma.doctor.findFirst({
      where: { id: doctorId },
      select: DOCTOR_SELECT
    });
    if (!doctor) throw new NotFoundException("Doctor not found");
    try {
      await resolveDoctorDepartmentId(this.prisma, doctor.id, targetHospitalId);
    } catch {
      throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
    }
    if (doctor.userId) {
      const user = await this.prisma.user.findFirst({
        where: { id: doctor.userId, hospitalId: targetHospitalId },
        select: { id: true }
      });
      if (!user) throw new NotFoundException(CROSS_HOSPITAL_DOCTOR_MESSAGE);
    }
    return doctor;
  }

  private staffWhere(
    targetHospitalId: string,
    opts: { q?: string; excludeDepartmentId?: string } = {}
  ): Prisma.UserWhereInput {
    return {
      hospitalId: targetHospitalId,
      NOT: STAFF_EXCLUSION,
      ...(opts.excludeDepartmentId
        ? {
            AND: [
              {
                OR: [
                  { departmentId: null },
                  { departmentId: { not: opts.excludeDepartmentId } }
                ]
              }
            ]
          }
        : {}),
      ...(opts.q ? { name: { contains: opts.q, mode: "insensitive" as const } } : {})
    };
  }

  async list(actor?: DepartmentActor | null, hospitalIdQuery?: string) {
    const tenant = requireTenantHospitalId(actor);
    // Internal:tenant selalu menang, hospitalId query DIABAIKAN (fail-safe, bukan 400).
    // ADMIN_SSO: query ?? default hospital existing dipertahankan.
    const hid = tenant ?? hospitalIdQuery ?? this.hospitalContext.getDefaultHospitalId();
    return this.prisma.department.findMany({
      where: { hospitalId: hid },
      include: DEPARTMENT_INCLUDE,
      orderBy: { name: "asc" }
    });
  }

  async get(actor?: DepartmentActor | null, id?: string) {
    const tenant = requireTenantHospitalId(actor);
    const dept = tenant
      ? await this.prisma.department.findFirst({
          where: { id, hospitalId: tenant },
          include: DEPARTMENT_INCLUDE
        })
      : await this.prisma.department.findUnique({ where: { id }, include: DEPARTMENT_INCLUDE });
    if (!dept) throw new NotFoundException("Department not found");
    return dept;
  }

  async create(actor: DepartmentActor | undefined, data: { name: string; code: string; description?: string; hospitalId?: string }) {
    const tenant = requireTenantHospitalId(actor);
    const hospitalId = tenant ?? data.hospitalId ?? this.hospitalContext.getDefaultHospitalId();
    return this.prisma.department.create({
      data: { name: data.name, code: data.code, description: data.description, hospitalId }
    });
  }

  async update(actor: DepartmentActor | undefined, id: string, data: { name?: string; description?: string }) {
    await this.get(actor, id);
    return this.prisma.department.update({ where: { id }, data });
  }

  /** Anggota departemen: dokter + staf tenant-scoped, tanpa email/PHI. */
  async members(actor: DepartmentActor | undefined, id: string) {
    const { dept, targetHospitalId } = await this.targetDepartment(actor, id);
    const [doctors, users] = await Promise.all([
      this.prisma.doctor.findMany({
        where: { departmentId: dept.id },
        select: DOCTOR_SELECT,
        orderBy: { name: "asc" }
      }),
      this.prisma.user.findMany({
        where: {
          departmentId: dept.id,
          hospitalId: targetHospitalId,
          NOT: STAFF_EXCLUSION
        },
        select: STAFF_SELECT,
        orderBy: { name: "asc" }
      })
    ]);
    return {
      id: dept.id,
      code: dept.code,
      name: dept.name,
      description: dept.description,
      hospitalId: dept.hospitalId,
      _count: { doctors: doctors.length, users: users.length },
      doctors: doctors.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        type: "doctor" as const,
        departmentId: d.departmentId
      })),
      staff: users.map((u) => ({
        id: u.id,
        name: u.name,
        type: "staff" as const,
        roleKeys: u.roles.map((r) => r.role.key),
        departmentId: u.departmentId
      }))
    };
  }

  /** Kandidat eligible untuk ditambah/dipindah; q hanya nama/kode, tanpa email/PII. */
  async candidates(
    actor: DepartmentActor | undefined,
    id: string,
    query: { type: string; q?: string; page?: string; limit?: string }
  ) {
    const type = parseMemberType(query.type);
    const { dept, targetHospitalId } = await this.targetDepartment(actor, id);
    const q = query.q?.trim();
    const { skip, take, page, limit } = toSkipTake(
      parsePositiveInt(query.page),
      parsePositiveInt(query.limit)
    );

    if (type === "staff") {
      const where = this.staffWhere(targetHospitalId, {
        q,
        excludeDepartmentId: dept.id
      });
      const [total, users] = await Promise.all([
        this.prisma.user.count({ where }),
        this.prisma.user.findMany({
          where,
          select: STAFF_SELECT,
          orderBy: { name: "asc" },
          skip,
          take
        })
      ]);
      const deptCodes = new Map<string, string>([[dept.id, dept.code]]);
      if (users.some((u) => u.departmentId && u.departmentId !== dept.id)) {
        const extra = await this.prisma.department.findMany({
          where: { hospitalId: targetHospitalId },
          select: { id: true, code: true }
        });
        for (const d of extra) deptCodes.set(d.id, d.code);
      }
      return {
        data: users.map((u) => ({
          id: u.id,
          name: u.name,
          type: "staff" as const,
          roleKeys: u.roles.map((r) => r.role.key),
          departmentId: u.departmentId,
          currentDepartmentCode: u.departmentId ? deptCodes.get(u.departmentId) ?? null : null,
          needsMove: Boolean(u.departmentId && u.departmentId !== dept.id)
        })),
        meta: { page, limit, total }
      };
    }

    // Dokter: pruned oleh departemen RS target dulu, lalu rantai util + Low-1.
    const targetDepts = await this.prisma.department.findMany({
      where: { hospitalId: targetHospitalId },
      select: { id: true, code: true }
    });
    const deptCodes = new Map(targetDepts.map((d) => [d.id, d.code]));
    const candidateWhere: Prisma.DoctorWhereInput = {
      AND: [{ OR: [{ departmentId: null }, { departmentId: { in: targetDepts.map((d) => d.id) } }] }],
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { code: { contains: q, mode: "insensitive" as const } }
            ]
          }
        : {})
    };
    const rows = await this.prisma.doctor.findMany({
      where: candidateWhere,
      select: DOCTOR_SELECT,
      orderBy: { name: "asc" }
    });
    const eligible: Array<Record<string, unknown>> = [];
    for (const doctor of rows) {
      if (doctor.departmentId === dept.id) continue;
      try {
        await this.assertDoctorEligible(doctor.id, targetHospitalId);
      } catch {
        continue;
      }
      eligible.push({
        id: doctor.id,
        name: doctor.name,
        code: doctor.code,
        type: "doctor" as const,
        departmentId: doctor.departmentId,
        currentDepartmentCode: doctor.departmentId ? deptCodes.get(doctor.departmentId) ?? null : null,
        needsMove: Boolean(doctor.departmentId && doctor.departmentId !== dept.id)
      });
    }
    return {
      data: eligible.slice(skip, skip + take),
      meta: { page, limit, total: eligible.length }
    };
  }

  /** Tambah/pindah: overwrite satu kolom entitas; idempotent; audit tanpa PII. */
  async addMember(
    actorId: string | undefined,
    actor: DepartmentActor | undefined,
    id: string,
    typeParam: string,
    memberId: string
  ) {
    const type = parseMemberType(typeParam);
    const { dept, targetHospitalId } = await this.targetDepartment(actor, id);

    if (type === "doctor") {
      const doctor = await this.assertDoctorEligible(memberId, targetHospitalId);
      await this.prisma.doctor.update({
        where: { id: memberId },
        data: { departmentId: dept.id }
      });
      await this.audit.create({
        actorId,
        action: AuditAction.OTHER,
        entity: "Doctor",
        entityId: memberId,
        hospitalId: dept.hospitalId,
        metadata: {
          departmentId: dept.id,
          fromDepartmentId: doctor.departmentId,
          toDepartmentId: dept.id
        }
      });
      return { id: memberId, type, departmentId: dept.id };
    }

    const staff = await this.prisma.user.findFirst({
      where: { id: memberId, ...this.staffWhere(targetHospitalId) },
      select: STAFF_SELECT
    });
    if (!staff) throw new NotFoundException("Staff not found in current hospital");
    await this.prisma.user.update({
      where: { id: memberId },
      data: { departmentId: dept.id }
    });
    await this.audit.create({
      actorId,
      action: AuditAction.OTHER,
      entity: "User",
      entityId: memberId,
      hospitalId: dept.hospitalId,
      metadata: {
        departmentId: dept.id,
        fromDepartmentId: staff.departmentId,
        toDepartmentId: dept.id
      }
    });
    return { id: memberId, type, departmentId: dept.id };
  }

  /** Keluarkan: departmentId → null hanya bila masih anggota departemen ini; idempotent. */
  async removeMember(
    actorId: string | undefined,
    actor: DepartmentActor | undefined,
    id: string,
    typeParam: string,
    memberId: string
  ) {
    const type = parseMemberType(typeParam);
    const { dept, targetHospitalId } = await this.targetDepartment(actor, id);

    if (type === "doctor") {
      const doctor = await this.assertDoctorEligible(memberId, targetHospitalId);
      if (doctor.departmentId === dept.id) {
        await this.prisma.doctor.update({
          where: { id: memberId },
          data: { departmentId: null }
        });
        await this.audit.create({
          actorId,
          action: AuditAction.OTHER,
          entity: "Doctor",
          entityId: memberId,
          hospitalId: dept.hospitalId,
          metadata: {
            departmentId: dept.id,
            fromDepartmentId: doctor.departmentId,
            toDepartmentId: null
          }
        });
      }
      return { id: memberId, type, departmentId: doctor.departmentId === dept.id ? null : doctor.departmentId };
    }

    const staff = await this.prisma.user.findFirst({
      where: { id: memberId, hospitalId: targetHospitalId, NOT: STAFF_EXCLUSION },
      select: STAFF_SELECT
    });
    if (!staff) throw new NotFoundException("Staff not found in current hospital");
    if (staff.departmentId === dept.id) {
      await this.prisma.user.update({
        where: { id: memberId },
        data: { departmentId: null }
      });
      await this.audit.create({
        actorId,
        action: AuditAction.OTHER,
        entity: "User",
        entityId: memberId,
        hospitalId: dept.hospitalId,
        metadata: {
          departmentId: dept.id,
          fromDepartmentId: staff.departmentId,
          toDepartmentId: null
        }
      });
    }
    return { id: memberId, type, departmentId: staff.departmentId === dept.id ? null : staff.departmentId };
  }
}

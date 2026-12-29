/**
 * @file patients.service.ts
 * @path apps/backend/src/modules/patients/patients.service.ts
 * @description [Batch 2 / A + UAT 28 Des 2026] Service pasien: identitas lengkap + PHI.
 *   - Write: MRN auto `MRN`+6 digit per RS (advisory lock), NIK 16 digit,
 *     gender MALE/FEMALE (legacy OTHER grandfather), DOB ≤ hari ini Jakarta,
 *     telepon digit 1–13, penjamin orang eksklusif (terenkripsi, tanpa blind index).
 *   - Read: list masked, detail penuh + audit `PATIENT_READ` strict (fail-closed).
 *   - Tenant: hospitalId dari sesi/DB; body hospitalId internal = 403.
 * @see plan/sa_simrs_0021_batch2.md §1 A.3/A.4/A.6
 * @see plan/sa_simrs_0032_uat_feedback.md §4 + addendum F-04
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus, Gender, Prisma } from "@prisma/client";

import { requireTenantHospitalId } from "../../common/auth/tenant.util";
import { PaginationQueryDto, toSkipTake } from "../../common/pagination/pagination";
import { jakartaDayKey } from "../../common/time/jakarta";
import { HospitalContextService } from "../../shared/context/hospital-context.service";
import { PrismaService } from "../../shared/prisma/prisma.service";
import type { JwtPayload } from "../auth/types";
import { EncryptionService } from "../encryption/encryption.service";

import { CreatePatientDto } from "./dto/create-patient.dto";
import { ListPatientsDto } from "./dto/list-patients.dto";
import { UpdatePatientDto } from "./dto/update-patient.dto";
import {
  assertBirthDate,
  assertNik,
  assertPhone,
  PHI_FIELDS,
  toPatientDetail,
  toPatientSummary
} from "./patient-phi.util";

/** Kolom aman + ciphertext (dipakai internal untuk masking; TIDAK pernah dikirim mentah ke response). */
const PHI_SELECT = {
  id: true,
  mrn: true,
  name: true,
  gender: true,
  bloodType: true,
  allergies: true,
  nikEncrypted: true,
  phoneEncrypted: true,
  addressEncrypted: true,
  dateOfBirthEncrypted: true,
  emergencyContactEncrypted: true,
  hospitalId: true,
  guarantorId: true,
  guarantor: { select: { id: true, code: true, name: true } },
  guarantorPersonName: true,
  guarantorPersonPhoneEncrypted: true,
  guarantorPersonAddressEncrypted: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.PatientSelect;

type PatientActor = JwtPayload;
type MrnTx = Pick<Prisma.TransactionClient, "patient">;

const MRN_FORMAT = /^MRN(\d{6})$/;

function isAdminSso(actor?: PatientActor): boolean {
  // Guard SSO sudah memvalidasi klaim admin+SIMRS exact-match (kontrak F1).
  return actor?.principalKind === "ADMIN_SSO";
}

function isKnownCode(error: unknown, code: string): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === code;
}

function p2002Targets(error: unknown): string[] {
  const target = (error as { meta?: { target?: unknown } } | null | undefined)?.meta?.target;
  if (Array.isArray(target)) return target.map(String);
  return typeof target === "string" ? [target] : [];
}

function hasPersonInput(input: {
  guarantorPersonName?: string;
  guarantorPersonPhone?: string;
  guarantorPersonAddress?: string;
}): boolean {
  return Boolean(
    input.guarantorPersonName?.trim() ||
      input.guarantorPersonPhone?.trim() ||
      input.guarantorPersonAddress?.trim()
  );
}

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hospitalContext: HospitalContextService,
    private readonly encryption: EncryptionService
  ) {}

  /** ADMIN_SSO bypass tenant; principal internal SELALU terikat hospitalId dari DB/sesi. */
  private requireTenantHospitalId(actor?: PatientActor): string | null {
    return requireTenantHospitalId(actor);
  }

  /** hospitalId dari body HANYA untuk ADMIN_SSO; internal mengirim body = 403. */
  private async resolveCreateHospitalId(actor: PatientActor | undefined, bodyHospitalId?: string | null): Promise<string> {
    if (isAdminSso(actor)) {
      if (bodyHospitalId?.trim()) {
        const hospital = await this.prisma.hospital.findUnique({
          where: { id: bodyHospitalId.trim() },
          select: { id: true }
        });
        if (!hospital) throw new BadRequestException("RS tujuan tidak ditemukan");
        return bodyHospitalId.trim();
      }
      return this.hospitalContext.getDefaultHospitalId();
    }

    if (bodyHospitalId !== undefined && bodyHospitalId !== null) {
      throw new ForbiddenException("hospitalId hanya dapat ditetapkan oleh ADMIN_SSO");
    }
    const tenant = this.requireTenantHospitalId(actor);
    if (!tenant) throw new ForbiddenException("Akses ditolak — tenant RS tidak tersedia");
    return tenant;
  }

  private async assertGuarantor(guarantorId: string, hospitalId: string): Promise<void> {
    const guarantor = await this.prisma.guarantor.findFirst({
      where: { id: guarantorId, hospitalId },
      select: { id: true }
    });
    if (!guarantor) throw new BadRequestException("Penjamin tidak ditemukan di RS ini");
  }

  /** Audit baca PHI — JALUR STRICT: gagal tulis = request gagal (tidak ditelan). */
  private async auditPatientRead(input: {
    actorId?: string | null;
    hospitalId: string | null;
    entityId: string;
    metadata: Prisma.InputJsonValue;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: AuditAction.PATIENT_READ,
        module: AuditModule.PATIENT,
        entity: "Patient",
        entityId: input.entityId,
        actorId: input.actorId ?? null,
        hospitalId: input.hospitalId,
        status: AuditStatus.SUCCESS,
        metadata: input.metadata
      }
    });
  }

  /** MRN berikutnya per RS dari suffix berpola terbesar; lompat legacy tak berpola. */
  private async nextMrn(tx: MrnTx, hospitalId: string): Promise<string> {
    const rows = await tx.patient.findMany({ where: { hospitalId }, select: { mrn: true } });
    let maxSuffix = 0;
    for (const row of rows) {
      const match = MRN_FORMAT.exec(row.mrn);
      if (match) maxSuffix = Math.max(maxSuffix, Number(match[1]));
    }
    let candidate = maxSuffix + 1;
    while (true) {
      const mrn = `MRN${String(candidate).padStart(6, "0")}`;
      const clash = await tx.patient.findFirst({ where: { mrn, hospitalId }, select: { id: true } });
      if (!clash) return mrn;
      candidate += 1;
    }
  }

  /** LIST — summary masked. Ciphertext dipakai internal, TIDAK ikut ke response. */
  async list(query: ListPatientsDto | PaginationQueryDto, actor?: PatientActor) {
    const tenant = this.requireTenantHospitalId(actor);
    const { skip, take, page, limit } = toSkipTake(query.page, query.limit);
    const where: Prisma.PatientWhereInput = tenant ? { hospitalId: tenant } : {};

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: "insensitive" as const } },
        { mrn: { contains: query.q, mode: "insensitive" as const } }
      ];
    }
    const nikSearch = "nik" in query && typeof query.nik === "string" && query.nik.trim() ? query.nik.trim() : null;
    const phoneSearch =
      "phone" in query && typeof query.phone === "string" && query.phone.trim() ? query.phone.trim() : null;
    if (nikSearch) where.nikBlindIndex = this.encryption.blindIndex(nikSearch);
    if (phoneSearch) where.phoneBlindIndex = this.encryption.blindIndex(phoneSearch);

    const [total, rows] = await Promise.all([
      this.prisma.patient.count({ where }),
      this.prisma.patient.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, select: PHI_SELECT })
    ]);

    // Audit pencarian PHI: reason + matchCount SAJA — NIK/HP tidak pernah dicatat.
    if (nikSearch || phoneSearch) {
      // ADMIN_SSO lintas RS → hospitalId null (FK AuditLog.hospitalId → Hospital.id).
      await this.auditPatientRead({
        hospitalId: tenant,
        actorId: actor?.localUserId ?? null,
        entityId: "search",
        metadata: {
          reason: nikSearch ? "search-nik" : "search-phone",
          matchCount: rows.length
        } as Prisma.InputJsonValue
      });
    }

    return {
      data: rows.map((row) => toPatientSummary(row, this.encryption)),
      meta: { page, limit, total }
    };
  }

  /** DETAIL — penuh + audit strict. Beda RS → 404 (tidak bocorkan keberadaan). */
  async get(id: string, actor?: PatientActor, actorId?: string) {
    const tenant = this.requireTenantHospitalId(actor);
    const row = await this.prisma.patient.findFirst({
      where: { id, ...(tenant ? { hospitalId: tenant } : {}) },
      select: PHI_SELECT
    });
    if (!row) throw new NotFoundException("Pasien tidak ditemukan");

    const detail = toPatientDetail(row, this.encryption);
    await this.auditPatientRead({
      actorId: actorId ?? actor?.localUserId ?? null,
      hospitalId: row.hospitalId,
      entityId: row.id,
      metadata: { fields: [...PHI_FIELDS] } as Prisma.InputJsonValue
    });
    return detail;
  }

  async getByUserId(userId: string, actor?: PatientActor, actorId?: string) {
    const tenant = this.requireTenantHospitalId(actor);
    const row = await this.prisma.patient.findFirst({
      where: { userId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: PHI_SELECT
    });
    if (!row) throw new NotFoundException("Profil pasien tidak ditemukan");

    const detail = toPatientDetail(row, this.encryption);
    // SSOT A.4: hanya getMine yang dikecualikan audit. Detail by-user WAJIB diaudit
    // fail-closed juga untuk ADMIN_SSO — actorId lokal tersedia via @ActorId().
    await this.auditPatientRead({
      actorId: actorId ?? actor?.localUserId ?? null,
      hospitalId: row.hospitalId,
      entityId: row.id,
      metadata: { fields: [...PHI_FIELDS] } as Prisma.InputJsonValue
    });
    return detail;
  }

  /** Portal NON-AKTIF — tanpa audit akses staf. */
  async getMine(userId: string) {
    const row = await this.prisma.patient.findFirst({ where: { userId }, select: PHI_SELECT });
    if (!row) throw new NotFoundException("Profil pasien tidak ditemukan");
    return toPatientDetail(row, this.encryption);
  }

  /** CREATE — satu transaksi (lock MRN + patient + audit), NIK unik per RS, tanpa plaintext baru. */
  async create(actor: PatientActor | undefined, actorId: string | undefined, input: CreatePatientDto) {
    const hospitalId = await this.resolveCreateHospitalId(actor, input.hospitalId);

    if (input.gender === Gender.OTHER) {
      throw new BadRequestException("Jenis kelamin wajib Laki-laki atau Perempuan");
    }
    const nik = assertNik(input.nik);
    const nikBlindIndex = this.encryption.blindIndex(nik);
    const duplicateNik = await this.prisma.patient.findFirst({
      where: { nikBlindIndex, hospitalId },
      select: { id: true }
    });
    if (duplicateNik) throw new ConflictException("NIK sudah terdaftar di RS ini");

    const birthDate = assertBirthDate(input.birthDate, jakartaDayKey());
    const phone = assertPhone(input.phone);
    const personPhone = assertPhone(input.guarantorPersonPhone);

    // [D7] Eksklusivitas: institusi ATAU orang lain (kombinasi → 400).
    if (input.guarantorId && hasPersonInput(input)) {
      throw new BadRequestException("Penjamin institusi dan penjamin orang lain tidak dapat dipilih bersamaan");
    }
    if (input.guarantorId) await this.assertGuarantor(input.guarantorId, hospitalId);

    const fields: string[] = ["mrn", "name", "nik", "gender"];
    const data: Prisma.PatientUncheckedCreateInput = {
      // mrn diisi di dalam transaksi setelah advisory lock.
      mrn: "",
      name: input.name.trim(),
      gender: input.gender,
      nikEncrypted: this.encryption.encryptField(nik),
      nikBlindIndex,
      bloodType: input.bloodType ?? null,
      allergies: input.allergies ?? [],
      hospitalId,
      departmentId: this.hospitalContext.getDefaultDepartmentId()
    };
    if (birthDate) {
      data.dateOfBirthEncrypted = this.encryption.encryptField(birthDate);
      fields.push("dob");
    }
    if (phone) {
      data.phoneEncrypted = this.encryption.encryptField(phone);
      data.phoneBlindIndex = this.encryption.blindIndex(phone);
      fields.push("phone");
    }
    if (input.address?.trim()) {
      data.addressEncrypted = this.encryption.encryptField(input.address.trim());
      fields.push("address");
    }
    if (input.emergencyContact?.trim()) {
      data.emergencyContactEncrypted = this.encryption.encryptField(input.emergencyContact.trim());
      fields.push("emergencyContact");
    }
    if (input.guarantorId) {
      data.guarantorId = input.guarantorId;
      fields.push("guarantorId");
    }
    if (input.guarantorPersonName?.trim()) {
      data.guarantorPersonName = input.guarantorPersonName.trim();
      fields.push("guarantorPersonName");
    }
    if (personPhone) {
      data.guarantorPersonPhoneEncrypted = this.encryption.encryptField(personPhone);
      fields.push("guarantorPersonPhoneEncrypted");
    }
    if (input.guarantorPersonAddress?.trim()) {
      data.guarantorPersonAddressEncrypted = this.encryption.encryptField(input.guarantorPersonAddress.trim());
      fields.push("guarantorPersonAddressEncrypted");
    }

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"mrn:" + hospitalId}))`;
        const mrn = await this.nextMrn(tx, hospitalId);
        const patient = await tx.patient.create({ data: { ...data, mrn }, select: PHI_SELECT });
        await tx.auditLog.create({
          data: {
            action: AuditAction.PATIENT_CREATE,
            module: AuditModule.PATIENT,
            entity: "Patient",
            entityId: patient.id,
            actorId: actorId ?? null,
            hospitalId,
            status: AuditStatus.SUCCESS,
            metadata: { mrn, hospitalId, fields } as Prisma.InputJsonValue
          }
        });
        return patient;
      });
    } catch (error) {
      if (isKnownCode(error, "P2002")) {
        const targets = p2002Targets(error);
        if (targets.some((t) => t.includes("nikBlindIndex"))) {
          throw new ConflictException("NIK sudah terdaftar di RS ini");
        }
        throw new ConflictException("No. RM sudah dipakai, gunakan nomor lain");
      }
      throw error;
    }
    return toPatientDetail(created, this.encryption);
  }

  /** UPDATE — partial, tenant-scoped, field yang dikirim saja dienkripsi ulang. */
  async update(actor: PatientActor | undefined, actorId: string | undefined, id: string, input: UpdatePatientDto) {
    const tenant = this.requireTenantHospitalId(actor);
    const current = await this.prisma.patient.findFirst({
      where: { id, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true, hospitalId: true, mrn: true, gender: true }
    });
    if (!current) throw new NotFoundException("Pasien tidak ditemukan");
    if (input.hospitalId !== undefined) {
      throw new BadRequestException("RS pasien tidak dapat diubah lewat update pasien");
    }

    const data: Prisma.PatientUncheckedUpdateInput = {};
    const fields: string[] = [];

    if (input.mrn !== undefined) {
      const mrn = input.mrn.trim();
      if (!mrn) throw new BadRequestException("No. RM wajib diisi");
      const duplicate = await this.prisma.patient.findFirst({
        where: { mrn, hospitalId: current.hospitalId, NOT: { id } },
        select: { id: true }
      });
      if (duplicate) throw new ConflictException("No. RM sudah dipakai, gunakan nomor lain");
      data.mrn = mrn;
      fields.push("mrn");
    }
    if (input.name !== undefined) {
      data.name = input.name.trim();
      fields.push("name");
    }
    if (input.gender !== undefined) {
      // [D8] Grandfather: OTHER hanya boleh bila sama dengan nilai tersimpan.
      if (input.gender === Gender.OTHER && current.gender !== Gender.OTHER) {
        throw new BadRequestException("Jenis kelamin wajib Laki-laki atau Perempuan");
      }
      data.gender = input.gender;
      fields.push("gender");
    }
    if (input.bloodType !== undefined) {
      data.bloodType = input.bloodType;
      fields.push("bloodType");
    }
    if (input.allergies !== undefined) {
      data.allergies = input.allergies;
      fields.push("allergies");
    }
    if (input.nik !== undefined) {
      const nik = assertNik(input.nik);
      const nikBlindIndex = this.encryption.blindIndex(nik);
      const duplicate = await this.prisma.patient.findFirst({
        where: { nikBlindIndex, hospitalId: current.hospitalId, NOT: { id } },
        select: { id: true }
      });
      if (duplicate) throw new ConflictException("NIK sudah terdaftar di RS ini");
      data.nikEncrypted = this.encryption.encryptField(nik);
      data.nikBlindIndex = nikBlindIndex;
      fields.push("nik");
    }
    if (input.phone !== undefined) {
      const phone = assertPhone(input.phone);
      data.phoneEncrypted = phone ? this.encryption.encryptField(phone) : null;
      data.phoneBlindIndex = phone ? this.encryption.blindIndex(phone) : null;
      fields.push("phone");
    }
    if (input.address !== undefined) {
      const address = input.address.trim();
      data.addressEncrypted = address ? this.encryption.encryptField(address) : null;
      fields.push("address");
    }
    if (input.birthDate !== undefined) {
      const birthDate = assertBirthDate(input.birthDate, jakartaDayKey());
      data.dateOfBirthEncrypted = birthDate ? this.encryption.encryptField(birthDate) : null;
      fields.push("dob");
    }
    if (input.emergencyContact !== undefined) {
      const contact = input.emergencyContact.trim();
      data.emergencyContactEncrypted = contact ? this.encryption.encryptField(contact) : null;
      fields.push("emergencyContact");
    }

    // [D7] Eksklusivitas penjamin + pembersihan field mode lawan saat pindah mode.
    const personProvided =
      input.guarantorPersonName !== undefined ||
      input.guarantorPersonPhone !== undefined ||
      input.guarantorPersonAddress !== undefined;
    const hasInstitution = Boolean(input.guarantorId?.trim());
    const hasPerson = hasPersonInput(input);
    if (hasInstitution && hasPerson) {
      throw new BadRequestException("Penjamin institusi dan penjamin orang lain tidak dapat dipilih bersamaan");
    }
    if (input.guarantorId !== undefined) {
      if (hasInstitution) await this.assertGuarantor(input.guarantorId!, current.hospitalId);
      data.guarantorId = input.guarantorId || null;
      fields.push("guarantorId");
    }
    if (hasInstitution) {
      data.guarantorPersonName = null;
      data.guarantorPersonPhoneEncrypted = null;
      data.guarantorPersonAddressEncrypted = null;
    }
    if (personProvided || hasPerson) {
      const personName = input.guarantorPersonName?.trim() || null;
      const personPhone = assertPhone(input.guarantorPersonPhone);
      const personAddress = input.guarantorPersonAddress?.trim() || null;
      data.guarantorPersonName = personName;
      data.guarantorPersonPhoneEncrypted = personPhone ? this.encryption.encryptField(personPhone) : null;
      data.guarantorPersonAddressEncrypted = personAddress ? this.encryption.encryptField(personAddress) : null;
      if (hasPerson) data.guarantorId = null;
      fields.push("guarantorPersonName", "guarantorPersonPhoneEncrypted", "guarantorPersonAddressEncrypted");
    }

    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const patient = await tx.patient.update({ where: { id }, data, select: PHI_SELECT });
        await tx.auditLog.create({
          data: {
            action: AuditAction.PATIENT_UPDATE,
            module: AuditModule.PATIENT,
            entity: "Patient",
            entityId: id,
            actorId: actorId ?? null,
            hospitalId: current.hospitalId,
            status: AuditStatus.SUCCESS,
            metadata: { fields } as Prisma.InputJsonValue
          }
        });
        return patient;
      });
    } catch (error) {
      if (isKnownCode(error, "P2002")) {
        const targets = p2002Targets(error);
        if (targets.some((t) => t.includes("nikBlindIndex"))) {
          throw new ConflictException("NIK sudah terdaftar di RS ini");
        }
        throw new ConflictException("No. RM sudah dipakai, gunakan nomor lain");
      }
      throw error;
    }
    return toPatientDetail(updated, this.encryption);
  }

  /** DELETE — tenant-scoped; P2003 → 409 ramah (detail FK tidak bocor). */
  async remove(actor: PatientActor | undefined, actorId: string | undefined, id: string) {
    const tenant = this.requireTenantHospitalId(actor);
    const current = await this.prisma.patient.findFirst({
      where: { id, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true, mrn: true, hospitalId: true }
    });
    if (!current) throw new NotFoundException("Pasien tidak ditemukan");

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.patient.delete({ where: { id } });
        await tx.auditLog.create({
          data: {
            action: AuditAction.PATIENT_DELETE,
            module: AuditModule.PATIENT,
            entity: "Patient",
            entityId: id,
            actorId: actorId ?? null,
            hospitalId: current.hospitalId,
            status: AuditStatus.SUCCESS,
            metadata: { mrn: current.mrn } as Prisma.InputJsonValue
          }
        });
      });
    } catch (error) {
      if (isKnownCode(error, "P2003")) {
        throw new ConflictException("Pasien masih punya data kunjungan");
      }
      throw error;
    }
    return { id };
  }
}

/**
 * Batch 2 item A — identitas pasien lengkap + PHI.
 * Runner: bun test apps/backend/test/patients
 *
 * ZERO dependency baru, ZERO PHI/secret nyata, ZERO tulis ke DB prod/sentral.
 * Prisma & EncryptionService & HospitalContext di-FAKE (in-memory).
 * Semua NIK/HP di bawah = data FIKTIF (bukan data pasien nyata).
 */

import "reflect-metadata";

import { createHash } from "node:crypto";

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import { describe, expect, it } from "bun:test";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import { PermissionsGuard } from "../../src/common/auth/permissions.guard";
import type { JwtPayload } from "../../src/modules/auth/types";
import { EncryptionService } from "../../src/modules/encryption/encryption.service";
import { CreatePatientDto } from "../../src/modules/patients/dto/create-patient.dto";
import { PatientsService } from "../../src/modules/patients/patients.service";
import { HospitalContextService } from "../../src/shared/context/hospital-context.service";
import type { PrismaService } from "../../src/shared/prisma/prisma.service";

// ───────────────────────────── fake infrastructure ─────────────────────────────

type PatientRow = Record<string, unknown> & {
  id: string;
  mrn: string;
  name: string;
  gender: string;
  hospitalId: string;
  nikEncrypted: string | null;
  nikBlindIndex: string | null;
  phoneEncrypted: string | null;
  phoneBlindIndex: string | null;
  addressEncrypted: string | null;
  dateOfBirthEncrypted: string | null;
  emergencyContactEncrypted: string | null;
  guarantorId: string | null;
  guarantorPersonName: string | null;
  guarantorPersonPhoneEncrypted: string | null;
  guarantorPersonAddressEncrypted: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const HOSPITAL_A = "hospital-a";
const HOSPITAL_B = "hospital-b";

/** NIK fiktif 16 digit — bukan data nyata. */
const NIK_1 = "9999999999990001";
const NIK_2 = "9999999999990002";

function makeFake() {
  const patients: PatientRow[] = [];
  const audits: Record<string, unknown>[] = [];
  let seq = 0;
  let auditFail = false;
  let deleteFkViolation = false;

  const encryption = {
    encryptField: (value: string) => `enc:${Buffer.from(value).toString("hex")}`,
    decryptField: (ciphertext: string) => Buffer.from(ciphertext.slice(4), "hex").toString("utf8"),
    blindIndex: (value: string) => `hmac:${createHash("sha256").update(value.trim().toLowerCase()).digest("hex")}`,
    encryptOptional: (value?: string | null) => (value ? `enc:${Buffer.from(value).toString("hex")}` : undefined),
    decryptOptional: (ciphertext?: string | null) => {
      if (!ciphertext) return undefined;
      if (!ciphertext.startsWith("enc:")) throw new Error("fail-closed-decrypt");
      return Buffer.from(ciphertext.slice(4), "hex").toString("utf8");
    }
  };

  const project = (row: PatientRow, select?: Record<string, unknown>): Record<string, unknown> => {
    if (!select) return { ...row };
    const result: Record<string, unknown> = {};
    for (const [key, enabled] of Object.entries(select)) {
      if (enabled === true) result[key] = row[key];
      if (enabled && typeof enabled === "object") {
        result[key] = key === "guarantor" ? (row.guarantorId ? { id: row.guarantorId, code: "UMUM", name: "Umum" } : null) : null;
      }
    }
    return result;
  };

  const matches = (row: PatientRow, where: Record<string, unknown> = {}): boolean => {
    if (where.id && row.id !== where.id) return false;
    if (where.userId && row.userId !== where.userId) return false;
    if (where.hospitalId && row.hospitalId !== where.hospitalId) return false;
    if (where.mrn && row.mrn !== where.mrn) return false;
    if (where.nikBlindIndex && row.nikBlindIndex !== where.nikBlindIndex) return false;
    if (where.phoneBlindIndex && row.phoneBlindIndex !== where.phoneBlindIndex) return false;
    const not = where.NOT as Record<string, unknown> | undefined;
    if (not?.id && row.id === not.id) return false;
    const or = where.OR as Array<Record<string, { contains: string }>> | undefined;
    if (or?.length) {
      const hit = or.some((clause) =>
        Object.values(clause).some((condition) => String(row[Object.keys(clause)[0]] ?? "").toLowerCase().includes(condition.contains.toLowerCase()))
      );
      if (!hit) return false;
    }
    return true;
  };

  const assertUnique = (data: Record<string, unknown>, exceptId?: string) => {
    if (data.mrn && patients.some((p) => p.mrn === data.mrn && p.hospitalId === data.hospitalId && p.id !== exceptId)) {
      throw { code: "P2002", meta: { target: ["mrn", "hospitalId"] } };
    }
    if (
      data.nikBlindIndex &&
      patients.some((p) => p.nikBlindIndex === data.nikBlindIndex && p.hospitalId === data.hospitalId && p.id !== exceptId)
    ) {
      throw { code: "P2002", meta: { target: ["nikBlindIndex", "hospitalId"] } };
    }
  };

  const prisma = {
    hospital: {
      findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id })
    },
    guarantor: {
      findFirst: async ({ where }: { where: { id: string; hospitalId: string } }) =>
        patients && where.id && where.hospitalId ? { id: where.id } : null
    },
    patient: {
      findFirst: async ({ where, select }: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
        const row = patients.find((p) => matches(p, where));
        return row ? project(row, select) : null;
      },
      findMany: async ({ where, select }: { where?: Record<string, unknown>; select?: Record<string, unknown> }) =>
        patients.filter((p) => matches(p, where)).map((p) => project(p, select)),
      count: async ({ where }: { where?: Record<string, unknown> }) => patients.filter((p) => matches(p, where)).length,
      create: async ({ data, select }: { data: Record<string, unknown>; select?: Record<string, unknown> }) => {
        assertUnique(data);
        const row: PatientRow = {
          id: `patient-${++seq}`,
          mrn: String(data.mrn),
          name: String(data.name),
          gender: String(data.gender),
          hospitalId: String(data.hospitalId),
          nikEncrypted: (data.nikEncrypted as string | null) ?? null,
          nikBlindIndex: (data.nikBlindIndex as string | null) ?? null,
          phoneEncrypted: (data.phoneEncrypted as string | null) ?? null,
          phoneBlindIndex: (data.phoneBlindIndex as string | null) ?? null,
          addressEncrypted: (data.addressEncrypted as string | null) ?? null,
          dateOfBirthEncrypted: (data.dateOfBirthEncrypted as string | null) ?? null,
          emergencyContactEncrypted: (data.emergencyContactEncrypted as string | null) ?? null,
          guarantorId: (data.guarantorId as string | null) ?? null,
          guarantorPersonName: (data.guarantorPersonName as string | null) ?? null,
          guarantorPersonPhoneEncrypted: (data.guarantorPersonPhoneEncrypted as string | null) ?? null,
          guarantorPersonAddressEncrypted: (data.guarantorPersonAddressEncrypted as string | null) ?? null,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        patients.push(row);
        return project(row, select);
      },
      update: async ({ where, data, select }: { where: { id: string }; data: Record<string, unknown>; select?: Record<string, unknown> }) => {
        const row = patients.find((p) => p.id === where.id);
        if (!row) throw new Error("not-found");
        assertUnique({ ...data, hospitalId: row.hospitalId }, row.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return project(row, select);
      },
      delete: async ({ where }: { where: { id: string } }) => {
        if (deleteFkViolation) throw { code: "P2003" };
        const index = patients.findIndex((p) => p.id === where.id);
        if (index < 0) throw new Error("not-found");
        patients.splice(index, 1);
        return { id: where.id };
      }
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (auditFail) throw new Error("audit-write-failed");
        audits.push(data);
        return data;
      }
    },
    $executeRaw: async () => 0,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma)
  };

  const context = {
    getDefaultHospitalId: () => HOSPITAL_A,
    getDefaultDepartmentId: () => "dept-1",
    refreshDefaultHospital: async () => undefined
  };

  const service = new PatientsService(
    prisma as unknown as PrismaService,
    context as unknown as HospitalContextService,
    encryption as unknown as EncryptionService
  );

  return {
    prisma,
    patients,
    audits,
    service,
    encryption,
    setAuditFail: (value: boolean) => { auditFail = value; },
    setDeleteFkViolation: (value: boolean) => { deleteFkViolation = value; }
  };
}

const ssoActor = (): JwtPayload => ({
  sub: "sso-sub-example",
  principalKind: "ADMIN_SSO",
  localUserId: "local-admin-1",
  email: "admin@example.local",
  roles: [],
  permissions: ["*"],
  role: "admin",
  scope: "SIMRS"
} as JwtPayload);

const staffActor = (hospitalId: string): JwtPayload => ({
  sub: "staff-example",
  principalKind: "INTERNAL_STAFF",
  localUserId: "local-staff-1",
  email: "staff@example.local",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["patients.read", "patients.write", "patients.delete"],
  hospitalId
});

const validCreate = {
  name: "Pasien Fiktif Satu",
  nik: NIK_1,
  gender: "FEMALE" as const,
  birthDate: "1990-05-17",
  bloodType: "O_POS" as const,
  allergies: ["penisilin"],
  emergencyContact: "081234567890",
  phone: "081234567891",
  address: "Jl. Fiktif No. 1"
};

// ─────────────────────────────────── tests ────────────────────────────────────

describe("Batch 2 / A — DTO & validasi NIK", () => {
  it("A-T02: NIK 15 digit / huruf dan gender kosong → 400, tidak ada row", () => {
    const badNik = plainToInstance(CreatePatientDto, { ...validCreate, nik: NIK_1.slice(0, 15) });
    expect(validateSync(badNik).some((e) => e.property === "nik")).toBe(true);

    const letters = plainToInstance(CreatePatientDto, { ...validCreate, nik: "A".repeat(16) });
    expect(validateSync(letters).some((e) => e.property === "nik")).toBe(true);

    const noGender = plainToInstance(CreatePatientDto, { ...validCreate, gender: undefined });
    expect(validateSync(noGender).some((e) => e.property === "gender")).toBe(true);

    const valid = plainToInstance(CreatePatientDto, validCreate);
    expect(validateSync(valid)).toHaveLength(0);
  });

  it("service mengulang assertNik (defense-in-depth)", async () => {
    const fake = makeFake();
    await expect(
      fake.service.create(ssoActor(), "local-admin-1", { ...validCreate, nik: "12345" })
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("Batch 2 / A — write path enkripsi & duplikat", () => {
  it("A-T01: create sukses; DB hanya ciphertext + blind index, plaintext tidak ditulis", async () => {
    const fake = makeFake();
    const result = await fake.service.create(ssoActor(), "local-admin-1", plainToInstance(CreatePatientDto, validCreate));
    const row = fake.patients[0];

    expect(result.nik).toBe(NIK_1);
    expect(row.nikEncrypted).not.toBe(NIK_1);
    expect(row.nikEncrypted?.startsWith("enc:")).toBe(true);
    expect(row.nikBlindIndex).toBe(fake.encryption.blindIndex(NIK_1));
    expect(row.phoneEncrypted?.startsWith("enc:")).toBe(true);
    expect(row.addressEncrypted?.startsWith("enc:")).toBe(true);
    expect(row.dateOfBirthEncrypted?.startsWith("enc:")).toBe(true);
    expect(row.emergencyContactEncrypted?.startsWith("enc:")).toBe(true);
    expect(row.phone).toBeUndefined();
    expect(row.address).toBeUndefined();
    expect(row.birthDate).toBeUndefined();
    expect(row.emergencyContact).toBeUndefined();
    expect(fake.audits[0]).toMatchObject({ action: "PATIENT_CREATE", entity: "Patient", actorId: "local-admin-1" });
    expect(JSON.stringify(fake.audits[0])).not.toContain(NIK_1);
  });

  it("A-T03: NIK sama di RS sama → 409; NIK sama di RS beda → 201 (MRN auto per RS)", async () => {
    const fake = makeFake();
    const first = await fake.service.create(ssoActor(), "local-admin-1", validCreate);
    expect(first.mrn).toBe("MRN000001");
    await expect(
      fake.service.create(ssoActor(), "local-admin-1", validCreate)
    ).rejects.toBeInstanceOf(ConflictException);

    const other = await fake.service.create(ssoActor(), "local-admin-1", {
      ...validCreate,
      hospitalId: HOSPITAL_B
    });
    expect(other.hospitalId).toBe(HOSPITAL_B);
    expect(other.mrn).toBe("MRN000001");
    expect(fake.patients).toHaveLength(2);
  });

  it("A-T08: principal internal mengirim hospitalId di body → 403", async () => {
    const fake = makeFake();
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, hospitalId: HOSPITAL_B })
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("update: field tidak dikirim tidak disentuh; hospitalId ditolak 400", async () => {
    const fake = makeFake();
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    const before = { ...fake.patients[0] };
    await fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { name: "Pasien Fiktif Update" });
    expect(fake.patients[0].nikEncrypted).toBe(before.nikEncrypted);
    expect(fake.patients[0].phoneEncrypted).toBe(before.phoneEncrypted);
    await expect(
      fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { hospitalId: HOSPITAL_B })
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("Batch 2 / A — read path, masking & audit", () => {
  it("A-T05: list hanya masked summary — tidak ada ciphertext/plaintext", async () => {
    const fake = makeFake();
    await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    const result = await fake.service.list({ page: 1, limit: 20 }, staffActor(HOSPITAL_A));
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(NIK_1);
    expect(serialized).not.toContain("081234567891");
    expect(serialized).not.toContain("enc:");
    expect(serialized).not.toContain("hmac:");
    expect(result.data[0].nikMasked).toBe("•".repeat(12) + "0001");
    expect(result.data[0].phoneMasked?.endsWith("7891")).toBe(true);
    expect(typeof result.data[0].age).toBe("number");
  });

  it("A-T06: detail penuh + AuditLog PATIENT_READ dengan actorId lokal, metadata tanpa PHI", async () => {
    const fake = makeFake();
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    const detail = await fake.service.get(created.id, staffActor(HOSPITAL_A), "local-staff-1");
    expect(detail.nik).toBe(NIK_1);
    expect(detail.phone).toBe("081234567891");
    expect(detail.birthDate).toBe("1990-05-17");
    const readAudit = fake.audits.find((a) => a.action === "PATIENT_READ");
    expect(readAudit).toMatchObject({
      entity: "Patient",
      entityId: created.id,
      actorId: "local-staff-1",
      hospitalId: HOSPITAL_A,
      module: "PATIENT"
    });
    expect(JSON.stringify(readAudit)).not.toContain(NIK_1);
    expect(JSON.stringify(readAudit)).not.toContain("081234567891");
  });

  it("A-t06b: audit gagal → request detail GAGAL (fail-closed, bukan sukses diam-diam)", async () => {
    const fake = makeFake();
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    fake.setAuditFail(true);
    await expect(fake.service.get(created.id, staffActor(HOSPITAL_A), "local-staff-1")).rejects.toThrow();
  });

  it("A-T06c: ADMIN_SSO by-user → tepat 1 PATIENT_READ dengan actorId lokal (tanpa nilai PHI)", async () => {
    const fake = makeFake();
    const created = await fake.service.create(ssoActor(), "local-admin-1", validCreate);
    fake.patients[0].userId = "user-fiktif-by-user";

    const detail = await fake.service.getByUserId("user-fiktif-by-user", ssoActor(), "local-admin-1");
    expect(detail.nik).toBe(NIK_1);

    const reads = fake.audits.filter((a) => a.action === "PATIENT_READ");
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({
      entity: "Patient",
      entityId: created.id,
      actorId: "local-admin-1",
      hospitalId: HOSPITAL_A,
      module: "PATIENT"
    });
    expect(JSON.stringify(reads[0])).not.toContain(NIK_1);
    expect(JSON.stringify(reads[0])).not.toContain("081234567891");
  });

  it("A-T06d: audit by-user gagal → ADMIN_SSO tidak mendapat detail (fail-closed)", async () => {
    const fake = makeFake();
    await fake.service.create(ssoActor(), "local-admin-1", validCreate);
    fake.patients[0].userId = "user-fiktif-audit-gagal";
    fake.setAuditFail(true);

    await expect(
      fake.service.getByUserId("user-fiktif-audit-gagal", ssoActor(), "local-admin-1")
    ).rejects.toThrow("audit-write-failed");
  });

  it("A-T09: cari NIK exact via blind index → ketemu + audit search-nik tanpa nilai", async () => {
    const fake = makeFake();
    await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    const result = await fake.service.list({ page: 1, limit: 20, nik: NIK_1 }, staffActor(HOSPITAL_A));
    expect(result.meta.total).toBe(1);
    const searchAudit = fake.audits.find((a) => a.action === "PATIENT_READ");
    expect(searchAudit?.metadata).toMatchObject({ reason: "search-nik", matchCount: 1 });
    expect(JSON.stringify(searchAudit)).not.toContain(NIK_1);
  });

  it("dekripsi gagal (kunci salah) → 500 fail-closed, TANPA fallback plaintext", async () => {
    const fake = makeFake();
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    fake.patients[0].nikEncrypted = "cipher-with-wrong-key";
    await expect(fake.service.get(created.id, staffActor(HOSPITAL_A), "local-staff-1")).rejects.toThrow();
  });
});

describe("Batch 2 / A — tenant isolation & permission", () => {
  it("A-T07: staff RS-A baca/ubah/hapus pasien RS-B → 404; list hanya RS-A", async () => {
    const fake = makeFake();
    const other = await fake.service.create(ssoActor(), "local-admin-1", {
      ...validCreate,
      nik: NIK_2,
      hospitalId: HOSPITAL_B
    });
    await expect(fake.service.get(other.id, staffActor(HOSPITAL_A), "local-staff-1")).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", other.id, { name: "X" })
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(fake.service.remove(staffActor(HOSPITAL_A), "local-staff-1", other.id)).rejects.toBeInstanceOf(NotFoundException);
    const list = await fake.service.list({ page: 1, limit: 20 }, staffActor(HOSPITAL_A));
    expect(list.meta.total).toBe(0);
  });

  it("A-T10: DELETE butuh patients.delete (bukan patients.write) — guard kanonis", () => {
    const guard = new PermissionsGuard({ getAllAndOverride: () => ["patients.delete"] } as unknown as Reflector);
    const canActivate = (permissions: string[]) => {
      const g = new PermissionsGuard({ getAllAndOverride: () => ["patients.delete"] } as unknown as Reflector);
      const req = { user: { permissions, principalKind: "INTERNAL_STAFF" } };
      return g.canActivate({ getHandler: () => undefined, getClass: () => undefined, switchToHttp: () => ({ getRequest: () => req }) } as never);
    };
    expect(() => canActivate(["patients.write"])).toThrow(ForbiddenException);
    expect(canActivate(["patients.delete"])).toBe(true);
    expect(guard).toBeInstanceOf(PermissionsGuard);
  });

  it("remove: P2003 (masih dipakai kunjungan) → 409 ramah", async () => {
    const fake = makeFake();
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    fake.setDeleteFkViolation(true);
    await expect(fake.service.remove(staffActor(HOSPITAL_A), "local-staff-1", created.id)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it("A-T11: ENCRYPTION_KEY hilang → EncryptionService gagal start (fail-closed)", () => {
    expect(() => new EncryptionService({ get: () => undefined } as never)).toThrow();
  });
});

const nikFor = (n: number) => String(9999999999990000 + n);

describe("UAT 28 Des 2026 — validasi pasien & penjamin orang (D1/D7/D8/D9/F-04)", () => {
  it("MRN otomatis berurutan MRN+6 digit per RS; lompat legacy tak berpola", async () => {
    const fake = makeFake();
    fake.patients.push({
      id: "legacy-1",
      mrn: "MRN-LEGACY",
      name: "Legacy",
      gender: "MALE",
      hospitalId: HOSPITAL_A,
      nikEncrypted: null,
      nikBlindIndex: null,
      phoneEncrypted: null,
      phoneBlindIndex: null,
      addressEncrypted: null,
      dateOfBirthEncrypted: null,
      emergencyContactEncrypted: null,
      guarantorId: null,
      guarantorPersonName: null,
      guarantorPersonPhoneEncrypted: null,
      guarantorPersonAddressEncrypted: null,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    const first = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, nik: nikFor(1) });
    const second = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, nik: nikFor(2) });
    expect(first.mrn).toBe("MRN000001");
    expect(second.mrn).toBe("MRN000002");
    expect(first.mrn).not.toContain("LEGACY");
  });

  it("gender OTHER ditolak create; legacy OTHER grandfather saat edit bila nilai sama", async () => {
    const fake = makeFake();
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, gender: "OTHER" as const })
    ).rejects.toBeInstanceOf(BadRequestException);

    const legacy = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    fake.patients[0].gender = "OTHER";
    const same = await fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", legacy.id, { gender: "OTHER" as const });
    expect(same.gender).toBe("OTHER");
    // D8: OTHER → FEMALE (koreksi legacy) diperbolehkan, sebaliknya ditolak.
    const corrected = await fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", legacy.id, {
      gender: "FEMALE" as const
    });
    expect(corrected.gender).toBe("FEMALE");
    await expect(
      fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", legacy.id, { gender: "OTHER" as const })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("DOB masa depan ditolak create & update; hari ini diterima", async () => {
    const fake = makeFake();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, birthDate: tomorrow })
    ).rejects.toBeInstanceOf(BadRequestException);
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", validCreate);
    await expect(
      fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { birthDate: tomorrow })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("telepon 14 digit / huruf ditolak; kosong diterima (create & update)", async () => {
    const fake = makeFake();
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, phone: "08123456789012" })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, phone: "+628123456789" })
    ).rejects.toBeInstanceOf(BadRequestException);
    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", { ...validCreate, phone: "" });
    expect(created.phone).toBeNull();
    await expect(
      fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { phone: "0812abc" })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("F-04/D7: penjamin orang eksklusif, terenkripsi, list hanya nama + ekor termask, audit tanpa nilai", async () => {
    const fake = makeFake();
    const personPhone = "081234567899";
    const personAddress = "Jl. Penjamin Fiktif 9";
    await expect(
      fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", {
        ...validCreate,
        guarantorId: "guarantor-1",
        guarantorPersonName: "Penjamin Fiktif"
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    const created = await fake.service.create(staffActor(HOSPITAL_A), "local-staff-1", {
      ...validCreate,
      guarantorPersonName: "Penjamin Fiktif",
      guarantorPersonPhone: personPhone,
      guarantorPersonAddress: personAddress
    });
    expect(created.guarantorPersonName).toBe("Penjamin Fiktif");
    expect(created.guarantorPersonPhone).toBe(personPhone);
    expect(created.guarantorPersonAddress).toBe(personAddress);
    expect(fake.patients[0].guarantorPersonPhoneEncrypted?.startsWith("enc:")).toBe(true);
    expect(fake.patients[0].guarantorPersonAddressEncrypted?.startsWith("enc:")).toBe(true);

    const list = await fake.service.list({ page: 1, limit: 20 }, staffActor(HOSPITAL_A));
    const serialized = JSON.stringify(list);
    expect(serialized).not.toContain(personPhone);
    expect(serialized).not.toContain(personAddress);
    expect(list.data[0].guarantorPersonName).toBe("Penjamin Fiktif");
    expect(list.data[0].guarantorPersonPhoneMasked?.endsWith("7899")).toBe(true);

    const createAudit = fake.audits[0];
    expect(JSON.stringify(createAudit)).not.toContain(personPhone);
    expect(JSON.stringify(createAudit)).not.toContain(personAddress);
    expect(createAudit.metadata).toMatchObject({
      fields: expect.arrayContaining(["guarantorPersonName", "guarantorPersonPhoneEncrypted", "guarantorPersonAddressEncrypted"])
    });

    // Pindah mode Orang → Institusi membersihkan field orang.
    await fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { guarantorId: "guarantor-1" });
    expect(fake.patients[0].guarantorPersonName).toBeNull();
    expect(fake.patients[0].guarantorPersonPhoneEncrypted).toBeNull();
    expect(fake.patients[0].guarantorPersonAddressEncrypted).toBeNull();
    // "Tanpa penjamin" benar-benar mengosongkan institusi.
    await fake.service.update(staffActor(HOSPITAL_A), "local-staff-1", created.id, { guarantorId: "" });
    expect(fake.patients[0].guarantorId).toBeNull();
  });
});

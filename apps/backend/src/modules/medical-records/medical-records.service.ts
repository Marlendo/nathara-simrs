/**
 * @file medical-records.service.ts
 * @path apps/backend/src/modules/medical-records/medical-records.service.ts
 * @description Service bisnis medical-records: logika domain & Prisma. Rekam medis elektronik: SOAP, diagnosis ICD, finalisasi, kerahasiaan.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditAction, AuditModule, MedicalRecordStatus } from "@prisma/client";

import { isAdminSsoActor, requireTenantHospitalId } from "../../common/auth/tenant.util";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import type { JwtPayload } from "../auth/types";
import { EncryptionService } from "../encryption/encryption.service";
import { ListAvailableResultsDto } from "../result-validation/dto/result-validation.dto";
import { ResultRow, ResultValidationService } from "../result-validation/result-validation.service";
import { stripHtmlToResumeText } from "./resume-text.util";

/** [SA-SIMRS-0037] Principal minimal yang dibutuhkan tenant + identitas aktor. */
type MedicalRecordActor = Pick<JwtPayload, "principalKind" | "hospitalId" | "sub">;

type ResumeDiagnosis = { icdCode: string; icdDescription: string; type: string };
type ResumePrescription = {
  status: string;
  items: Array<{ medicineName: string; dose: string; frequency: string; duration: string; quantity: number }>;
};
type ResumeAction = {
  performedAt: Date;
  notes: string | null;
  action: { code: string; name: string };
};
/** [SA-SIMRS-0039 §3.1] SOAP terdekripsi (tanpa copy/gabung chiefComplaint↔subjective). */
type ResumeSoap = {
  chiefComplaint?: string | null;
  subjective?: string | null;
  objective?: string | null;
  assessment?: string | null;
  plan?: string | null;
};

@Injectable()
export class MedicalRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly encryption: EncryptionService,
    private readonly results: ResultValidationService
  ) {}

  async getByVisit(visitId: string, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true }
    });
    if (!visit) throw new NotFoundException("Medical record not found");
    const record = await this.prisma.medicalRecord.findUnique({
      where: { visitId },
      include: { diagnoses: true, prescriptions: { include: { items: true } } }
    });
    if (!record) throw new NotFoundException("Medical record not found");
    return this.decryptRecord(record);
  }

  async get(id: string, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id },
      include: { diagnoses: true, prescriptions: { include: { items: true } }, visit: true }
    });
    if (!record || (tenant && record.visit?.hospitalId !== tenant)) {
      throw new NotFoundException("Medical record not found");
    }
    return this.decryptRecord(record);
  }

  /** [F6 / AC-2] Resume terbit satu per Visit — tenant-scoped fail-closed. */
  async getResumeByVisit(visitId: string, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true }
    });
    if (!visit) throw new NotFoundException("Resume medis belum terbit untuk kunjungan ini");
    const resume = await this.prisma.medicalRecordResume.findUnique({ where: { visitId } });
    if (!resume) throw new NotFoundException("Resume medis belum terbit untuk kunjungan ini");
    return resume;
  }

  /**
   * [F6 / AC-2 + SA-SIMRS-0039 §3.3] Ringkasan SOAP (hanya yang non-kosong setelah
   * strip) + empat bagian lama [SUMBER tahap 10]. Hasil penunjang hanya berasal
   * dari kontrak baca Fase 4 — HANYA APPROVED, PENDING tidak pernah masuk.
   */
  private buildResumeSummary(input: {
    visitId: string;
    diagnoses: ResumeDiagnosis[];
    actions: ResumeAction[];
    prescriptions: ResumePrescription[];
    results: ResultRow[];
    soap?: ResumeSoap;
  }) {
    const lines = ["Resume Medis — Nathara SIMRS", `Visit: ${input.visitId}`];
    // [SA-SIMRS-0039 §3.3] Satu blok per field non-kosong; tanpa SOAP = format lama byte-identik.
    if (input.soap) {
      const soapBlocks: Array<[string, string | null | undefined]> = [
        ["Keluhan utama:", input.soap.chiefComplaint],
        ["Subjective (S):", input.soap.subjective],
        ["Objective (O):", input.soap.objective],
        ["Assessment (A):", input.soap.assessment],
        ["Plan (P):", input.soap.plan]
      ];
      for (const [label, raw] of soapBlocks) {
        const text = stripHtmlToResumeText(raw);
        if (text) lines.push("", label, text);
      }
    }
    lines.push(
      "",
      "Diagnosis:",
      ...(input.diagnoses.length
        ? input.diagnoses.map((d) => `- ${d.icdCode} ${d.icdDescription} (${d.type})`)
        : ["- Tidak ada diagnosis tercatat"]),
      "",
      "Tindakan:",
      ...(input.actions.length
        ? input.actions.map(
            (a) =>
              `- ${a.action.name} (${a.action.code}) · ${a.performedAt.toISOString()}${a.notes ? ` · ${a.notes}` : ""}`
          )
        : ["- Tidak ada tindakan tercatat"]),
      "",
      "Resep:",
      ...(input.prescriptions.length
        ? input.prescriptions.flatMap((p) =>
            p.items.map(
              (i) => `- ${i.medicineName} · ${i.dose} · ${i.frequency} · ${i.duration} · ${i.quantity}`
            )
          )
        : ["- Tidak ada resep tercatat"]),
      "",
      "Hasil tersedia (APPROVED):",
      ...(input.results.length
        ? input.results.map((r) => `- [${r.kind}] ${r.orderLabel}: ${r.detail ?? "(tanpa detail teks)"}`)
        : ["- Tidak ada hasil tervalidasi tercatat"])
    );
    return lines.join("\n");
  }

  async create(visitId: string, actorId: string | undefined, data: Record<string, unknown>, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const visit = await this.prisma.visit.findFirst({
      where: { id: visitId, ...(tenant ? { hospitalId: tenant } : {}) },
      select: { id: true }
    });
    if (!visit) throw new NotFoundException("Visit not found");

    const existing = await this.prisma.medicalRecord.findUnique({ where: { visitId } });
    if (existing) throw new BadRequestException("Medical record already exists for this visit");

    // [sec_simrs_0037 K1] Keluhan utama HANYA tersimpan terenkripsi (tanpa plaintext baru).
    const record = await this.prisma.medicalRecord.create({
      data: {
        visitId,
        chiefComplaintEncrypted: this.encryption.encryptOptional(data.chiefComplaint as string),
        subjectiveEncrypted: this.encryption.encryptOptional(data.subjective as string),
        objectiveEncrypted: this.encryption.encryptOptional(data.objective as string),
        assessmentEncrypted: this.encryption.encryptOptional(data.assessment as string),
        planEncrypted: this.encryption.encryptOptional(data.plan as string),
        vitalSigns: data.vitalSigns as object | undefined,
        status: "DRAFT"
      }
    });
    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_UPDATE,
      entity: "MedicalRecord",
      entityId: record.id
    });
    return this.get(record.id, actor);
  }

  async update(id: string, actorId: string | undefined, data: Record<string, unknown>, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id },
      include: { visit: { select: { hospitalId: true } } }
    });
    if (!record || (tenant && record.visit?.hospitalId !== tenant)) {
      throw new NotFoundException("Medical record not found");
    }
    if (record.status === "FINAL" || record.status === "ARCHIVED") {
      throw new BadRequestException("Cannot edit finalized medical record");
    }

    // [sec_simrs_0037 T2] `status` tidak lagi diterima dari body — FINAL hanya lewat finalize.
    // [sec_simrs_0037 K1] chiefComplaint hanya ditulis ke kolom terenkripsi.
    await this.prisma.medicalRecord.update({
      where: { id },
      data: {
        chiefComplaintEncrypted: data.chiefComplaint
          ? this.encryption.encryptField(data.chiefComplaint as string)
          : undefined,
        subjectiveEncrypted: data.subjective
          ? this.encryption.encryptField(data.subjective as string)
          : undefined,
        objectiveEncrypted: data.objective
          ? this.encryption.encryptField(data.objective as string)
          : undefined,
        assessmentEncrypted: data.assessment
          ? this.encryption.encryptField(data.assessment as string)
          : undefined,
        planEncrypted: data.plan ? this.encryption.encryptField(data.plan as string) : undefined,
        vitalSigns: data.vitalSigns as object | undefined
      }
    });
    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_UPDATE,
      entity: "MedicalRecord",
      entityId: id
    });
    return this.get(id, actor);
  }

  /**
   * [F6 / AC-2, AC-3] Finalisasi RME = titik ikat kasir↔RME (putusan §9.5):
   * tagihan HARUS jelas (PAID atau tertanggung penjamin) sebelum RME FINAL;
   * saat FINAL, resume diterbitkan otomatis dari diagnosis+tindakan+resep+
   * hasil APPROVED. NOL perubahan guard SSO, NOL data historis diubah.
   */
  async finalize(
    id: string,
    actorId: string | undefined,
    signatureData: string | undefined,
    actor: MedicalRecordActor
  ) {
    const tenant = requireTenantHospitalId(actor);
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id },
      include: {
        diagnoses: true,
        prescriptions: { include: { items: true } },
        visit: { select: { hospitalId: true } }
      }
    });
    if (!record || (tenant && record.visit?.hospitalId !== tenant)) {
      throw new NotFoundException("Medical record not found");
    }

    const alreadyFinal = record.status === MedicalRecordStatus.FINAL;
    const existingResume = await this.prisma.medicalRecordResume.findUnique({
      where: { visitId: record.visitId }
    });
    if (alreadyFinal && existingResume) return this.get(id, actor);

    // Arah final: bayar dulu, baru RME final. Sama dengan definisi "lunas" F5 AC-1.
    const [visit, invoice] = await Promise.all([
      this.prisma.visit.findUnique({
        where: { id: record.visitId },
        select: { guarantorId: true }
      }),
      this.prisma.billingInvoice.findUnique({
        where: { visitId: record.visitId },
        select: { id: true, status: true, guarantorId: true }
      })
    ]);
    const invoicePaid = invoice?.status === "PAID";
    const guarantorCovered =
      Boolean(visit?.guarantorId) && Boolean(invoice) && invoice?.guarantorId === visit?.guarantorId;
    if (!invoicePaid && !guarantorCovered) {
      throw new BadRequestException(
        "Tagihan kunjungan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME (Fase 6)"
      );
    }

    // Satu-satunya kontrak baca hasil tersedia: /results/available → HANYA APPROVED.
    // [sec_simrs_0037 T3] @ActorId() sudah cuid lokal untuk kedua pintu; jangan lookup supabaseSub.
    const [available, actions] = await Promise.all([
      this.results.available({ visitId: record.visitId, page: 1, limit: 100 } as ListAvailableResultsDto),
      this.prisma.medicalActionExecution.findMany({
        where: { visitId: record.visitId },
        select: {
          performedAt: true,
          notes: true,
          action: { select: { code: true, name: true } }
        },
        orderBy: { performedAt: "asc" }
      })
    ]);
    const actorSub = isAdminSsoActor(actor) ? (actor.sub ?? null) : null;
    const actorLocalId = actorId ?? null;

    // [sec_simrs_0039 #6] decryptRecord fail-closed (kunci salah = throw 500):
    // TIDAK dibungkus try/catch→null agar resume tidak terbit tanpa SOAP.
    const decrypted = this.decryptRecord(record);
    const summary = this.buildResumeSummary({
      visitId: record.visitId,
      diagnoses: record.diagnoses,
      actions,
      prescriptions: record.prescriptions,
      results: available.data,
      soap: {
        chiefComplaint: decrypted.chiefComplaint,
        subjective: decrypted.subjective,
        objective: decrypted.objective,
        assessment: decrypted.assessment,
        plan: decrypted.plan
      }
    });

    const resume = await this.prisma.$transaction(async (tx) => {
      if (!alreadyFinal) {
        await tx.medicalRecord.update({
          where: { id },
          data: { status: MedicalRecordStatus.FINAL, signedAt: new Date(), signatureData }
        });
      }
      return tx.medicalRecordResume.upsert({
        where: { visitId: record.visitId },
        create: {
          visitId: record.visitId,
          medicalRecordId: id,
          summary,
          actorSub,
          actorLocalId
        },
        update: {
          medicalRecordId: id,
          summary,
          issuedAt: new Date(),
          actorSub,
          actorLocalId
        }
      });
    });

    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_FINALIZE,
      entity: "MedicalRecord",
      entityId: id
    });
    await this.audit.create({
      actorId: actorLocalId,
      action: AuditAction.RESUME_ISSUED,
      module: AuditModule.MEDICAL_RECORD,
      entity: "MedicalRecordResume",
      entityId: resume.id,
      description: "Resume medis diterbitkan saat finalisasi RME",
      metadata: {
        visitId: record.visitId,
        medicalRecordId: id,
        actorSub,
        counts: {
          diagnoses: record.diagnoses.length,
          actions: actions.length,
          prescriptions: record.prescriptions.length,
          approvedResults: available.data.length
        }
      }
    });
    return this.get(id, actor);
  }

  async addendum(id: string, actorId: string | undefined, text: string, actor: MedicalRecordActor) {
    const tenant = requireTenantHospitalId(actor);
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id },
      include: { visit: { select: { hospitalId: true } } }
    });
    if (!record || (tenant && record.visit?.hospitalId !== tenant)) {
      throw new NotFoundException("Medical record not found");
    }
    if (record.status !== "FINAL") throw new BadRequestException("Addendum only for finalized records");

    const prev = record.addendum ?? "";
    await this.prisma.medicalRecord.update({
      where: { id },
      data: { addendum: prev ? `${prev}\n---\n${text}` : text }
    });
    await this.audit.create({
      actorId,
      action: AuditAction.MEDICAL_RECORD_UPDATE,
      entity: "MedicalRecord",
      entityId: id,
      metadata: { type: "addendum" }
    });
    return this.get(id, actor);
  }

  private decryptRecord(record: Record<string, unknown>) {
    return {
      ...record,
      // [sec_simrs_0037 K1] Ciphertext didahulukan; plaintext lama hanya fallback backward-compatible.
      chiefComplaint:
        this.encryption.decryptOptional(record.chiefComplaintEncrypted as string) ??
        (record.chiefComplaint as string | undefined),
      subjective: this.encryption.decryptOptional(record.subjectiveEncrypted as string),
      objective: this.encryption.decryptOptional(record.objectiveEncrypted as string),
      assessment: this.encryption.decryptOptional(record.assessmentEncrypted as string),
      plan: this.encryption.decryptOptional(record.planEncrypted as string)
    };
  }
}

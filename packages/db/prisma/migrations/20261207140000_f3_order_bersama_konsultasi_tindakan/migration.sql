-- =============================================================================
-- [F3] Order Bersama (M5) + Konsultasi/Tindakan Medis (M6)
-- ADITIF SAJA: CREATE TYPE/TABLE/INDEX/FK. NOL drop, NOL update/delete data.
-- Tabel LaboratoryOrder + RadiologyOrder DIPERTAHANKAN — ClinicalOrder hanya menaut.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG16→18 kompat.
-- Check-dulu 2026-12-07: cluster Up + pg_isready OK + DB/role ADA + F1/F2 applied
--   + Visit=0 + BillingInvoice=0 + LaboratoryOrder=0 + RadiologyOrder=0
--   + 4 tabel F3 belum ADA → aman, tanpa backfill.
-- DITAHAN (roadmap Fase 3): urutan 6→7, opsionalitas tahap 5–8, tarif/katalog final,
--   validator hasil, field klinis final — TIDAK ada kolom karangan di sini.
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   drop 4 FK dari ClinicalOrder ke tabel lama, drop 4 tabel F3, drop 3 enum F3,
--   hapus 5 nilai AuditAction yang ditambahkan di bawah, lalu hapus baris migrasi ini
--   dari _prisma_migrations. Tidak dieksekusi di fase ini.
-- =============================================================================

-- CreateEnum
CREATE TYPE "ClinicalOrderType" AS ENUM ('LABORATORY', 'RADIOLOGY', 'CONSULTATION', 'MEDICAL_ACTION');
CREATE TYPE "ClinicalOrderStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "ConsultationStatus" AS ENUM ('REQUESTED', 'RESPONDED');

-- AlterEnum: jejak audit baru (nilai TIDAK dipakai dalam DDL migrasi ini).
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ORDER_CREATE' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ORDER_STATUS' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'CONSULTATION_REQUEST' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'CONSULTATION_RESPOND' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'MEDICAL_ACTION_EXECUTE' BEFORE 'OTHER';

-- CreateTable: satu pola order bersama.
CREATE TABLE "ClinicalOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "type" "ClinicalOrderType" NOT NULL,
    "status" "ClinicalOrderStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "orderedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "visitId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "laboratoryOrderId" TEXT,
    "radiologyOrderId" TEXT,

    CONSTRAINT "ClinicalOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable: konsultasi permintaan→jawaban (tepat 2 status).
CREATE TABLE "Consultation" (
    "id" TEXT NOT NULL,
    "clinicalOrderId" TEXT,
    "visitId" TEXT NOT NULL,
    "specialistId" TEXT,
    "requestNotes" TEXT,
    "response" TEXT,
    "status" "ConsultationStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consultation_pkey" PRIMARY KEY ("id")
);

-- CreateTable: katalog tindakan medis minimal (tanpa tarif).
CREATE TABLE "MedicalActionCatalog" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "hospitalId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicalActionCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable: eksekusi tindakan per visit (juga dipakai Tindakan IGD — tanpa jalur kedua).
CREATE TABLE "MedicalActionExecution" (
    "id" TEXT NOT NULL,
    "clinicalOrderId" TEXT,
    "visitId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicalActionExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalOrder_number_key" ON "ClinicalOrder"("number");
CREATE UNIQUE INDEX "ClinicalOrder_laboratoryOrderId_key" ON "ClinicalOrder"("laboratoryOrderId");
CREATE UNIQUE INDEX "ClinicalOrder_radiologyOrderId_key" ON "ClinicalOrder"("radiologyOrderId");
CREATE INDEX "ClinicalOrder_visitId_idx" ON "ClinicalOrder"("visitId");
CREATE INDEX "ClinicalOrder_doctorId_idx" ON "ClinicalOrder"("doctorId");
CREATE INDEX "ClinicalOrder_type_idx" ON "ClinicalOrder"("type");
CREATE INDEX "ClinicalOrder_status_idx" ON "ClinicalOrder"("status");
CREATE INDEX "ClinicalOrder_visitId_type_idx" ON "ClinicalOrder"("visitId", "type");
CREATE INDEX "ClinicalOrder_orderedAt_idx" ON "ClinicalOrder"("orderedAt");

CREATE UNIQUE INDEX "Consultation_clinicalOrderId_key" ON "Consultation"("clinicalOrderId");
CREATE INDEX "Consultation_visitId_idx" ON "Consultation"("visitId");
CREATE INDEX "Consultation_status_idx" ON "Consultation"("status");
CREATE INDEX "Consultation_specialistId_idx" ON "Consultation"("specialistId");

CREATE UNIQUE INDEX "MedicalActionCatalog_code_hospitalId_key" ON "MedicalActionCatalog"("code", "hospitalId");
CREATE INDEX "MedicalActionCatalog_hospitalId_idx" ON "MedicalActionCatalog"("hospitalId");

CREATE UNIQUE INDEX "MedicalActionExecution_clinicalOrderId_key" ON "MedicalActionExecution"("clinicalOrderId");
CREATE INDEX "MedicalActionExecution_visitId_idx" ON "MedicalActionExecution"("visitId");
CREATE INDEX "MedicalActionExecution_actionId_idx" ON "MedicalActionExecution"("actionId");
CREATE INDEX "MedicalActionExecution_doctorId_idx" ON "MedicalActionExecution"("doctorId");
CREATE INDEX "MedicalActionExecution_performedAt_idx" ON "MedicalActionExecution"("performedAt");

-- AddForeignKey: order bersama → Visit + Doctor + tabel lama (SET NULL bila tabel lama dihapus).
ALTER TABLE "ClinicalOrder" ADD CONSTRAINT "ClinicalOrder_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClinicalOrder" ADD CONSTRAINT "ClinicalOrder_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClinicalOrder" ADD CONSTRAINT "ClinicalOrder_laboratoryOrderId_fkey" FOREIGN KEY ("laboratoryOrderId") REFERENCES "LaboratoryOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClinicalOrder" ADD CONSTRAINT "ClinicalOrder_radiologyOrderId_fkey" FOREIGN KEY ("radiologyOrderId") REFERENCES "RadiologyOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: konsultasi → order bersama + Visit + dokter spesialis.
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_clinicalOrderId_fkey" FOREIGN KEY ("clinicalOrderId") REFERENCES "ClinicalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Doctor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: katalog/eksekusi tindakan.
ALTER TABLE "MedicalActionCatalog" ADD CONSTRAINT "MedicalActionCatalog_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalActionExecution" ADD CONSTRAINT "MedicalActionExecution_clinicalOrderId_fkey" FOREIGN KEY ("clinicalOrderId") REFERENCES "ClinicalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MedicalActionExecution" ADD CONSTRAINT "MedicalActionExecution_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalActionExecution" ADD CONSTRAINT "MedicalActionExecution_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "MedicalActionCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalActionExecution" ADD CONSTRAINT "MedicalActionExecution_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

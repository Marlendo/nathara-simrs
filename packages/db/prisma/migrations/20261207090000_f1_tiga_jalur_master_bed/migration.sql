-- =============================================================================
-- [F1 — AMANDEMEN OPSI B] Tiga jalur + asesmen/triage/admisi + Master Ruang/Bed penuh
-- ADITIF SAJA: JANGAN edit migrasi applied. NOL drop, NOL update data existing.
-- Cluster SENTRAL staging-postgres-18 / DB simrs. Prisma 6 / PG16→18 kompat.
-- Check-dulu: Visit = 0 row → kolom jalur NOT NULL tanpa backfill aman.
-- Isi klinis final (asesmen/triage), pindah-jalur, discharge = DITAHAN / fase lain.
-- =============================================================================

-- CreateEnum
CREATE TYPE "VisitJalur" AS ENUM ('RAJAL', 'IGD', 'RANAP');

-- AlterEnum (audit hunian; AC-R4). Nilai baru TIDAK dipakai di migrasi ini.
ALTER TYPE "AuditAction" ADD VALUE 'BED_ASSIGN' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'BED_TRANSFER' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE 'BED_RELEASE' BEFORE 'OTHER';

-- AlterTable: Visit — diskriminator jalur (wajib untuk Visit baru via DTO → 400).
ALTER TABLE "Visit" ADD COLUMN "jalur" "VisitJalur" NOT NULL;

-- CreateTable: asesmen minimal (1 per Visit; Rajal + IGD reuse struktur).
CREATE TABLE "VisitAssessment" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "notes" TEXT,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable: triage minimal (1 per Visit IGD).
CREATE TABLE "EmergencyTriage" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "notes" TEXT,
    "triagedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actionReferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyTriage_pkey" PRIMARY KEY ("id")
);

-- CreateTable: admisi Ranap (terpisah dari tahap 2).
CREATE TABLE "InpatientAdmission" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "admittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "careReferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InpatientAdmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Master Ruang (kapasitas = turunan jumlah bed aktif).
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "hospitalId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Master Bed. currentVisitId unique = invarian anti double-booking.
CREATE TABLE "Bed" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "currentVisitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bed_pkey" PRIMARY KEY ("id")
);

-- CreateTable: riwayat hunian visit↔bed + rentang waktu.
CREATE TABLE "BedOccupancy" (
    "id" TEXT NOT NULL,
    "bedId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "fromBedId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BedOccupancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VisitAssessment_visitId_key" ON "VisitAssessment"("visitId");
CREATE UNIQUE INDEX "EmergencyTriage_visitId_key" ON "EmergencyTriage"("visitId");
CREATE UNIQUE INDEX "InpatientAdmission_visitId_key" ON "InpatientAdmission"("visitId");
CREATE UNIQUE INDEX "Room_code_hospitalId_key" ON "Room"("code", "hospitalId");
CREATE UNIQUE INDEX "Bed_code_roomId_key" ON "Bed"("code", "roomId");
CREATE UNIQUE INDEX "Bed_currentVisitId_key" ON "Bed"("currentVisitId");
CREATE INDEX "Visit_jalur_idx" ON "Visit"("jalur");
CREATE INDEX "VisitAssessment_visitId_idx" ON "VisitAssessment"("visitId");
CREATE INDEX "EmergencyTriage_visitId_idx" ON "EmergencyTriage"("visitId");
CREATE INDEX "InpatientAdmission_visitId_idx" ON "InpatientAdmission"("visitId");
CREATE INDEX "Room_hospitalId_idx" ON "Room"("hospitalId");
CREATE INDEX "Bed_roomId_idx" ON "Bed"("roomId");
CREATE INDEX "BedOccupancy_bedId_idx" ON "BedOccupancy"("bedId");
CREATE INDEX "BedOccupancy_visitId_idx" ON "BedOccupancy"("visitId");
CREATE INDEX "BedOccupancy_endedAt_idx" ON "BedOccupancy"("endedAt");

-- AddForeignKey
ALTER TABLE "VisitAssessment" ADD CONSTRAINT "VisitAssessment_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmergencyTriage" ADD CONSTRAINT "EmergencyTriage_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InpatientAdmission" ADD CONSTRAINT "InpatientAdmission_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Room" ADD CONSTRAINT "Room_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Bed" ADD CONSTRAINT "Bed_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Bed" ADD CONSTRAINT "Bed_currentVisitId_fkey" FOREIGN KEY ("currentVisitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BedOccupancy" ADD CONSTRAINT "BedOccupancy_bedId_fkey" FOREIGN KEY ("bedId") REFERENCES "Bed"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BedOccupancy" ADD CONSTRAINT "BedOccupancy_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

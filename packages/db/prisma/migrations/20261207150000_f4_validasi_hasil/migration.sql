-- =============================================================================
-- [F4] Validasi Hasil — tulis VERIFIED/APPROVED + status radiologi.
-- ADITIF SAJA: ALTER TABLE ADD COLUMN + CREATE INDEX + ALTER TYPE ADD VALUE.
-- NOL drop, NOL update/delete data, NOL backfill, NOL seed demo.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG18.
-- Check-dulu 2026-12-07: cluster Up + pg_isready OK + DB/role ADA + F1/F2/F3 applied
--   + LaboratoryResult=0 + RadiologyResult=0 + ClinicalOrder=0 → aman, tanpa backfill.
-- Reuse enum "LabResultStatus" untuk status radio diizinkan roadmap Fase 4 IN-2.
-- DITAHAN (roadmap Fase 4): validator per profesi, VERIFIED vs APPROVED final,
--   CANCELLED — TIDAK ada kolom/karangan requirement baru di sini.
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   DROP INDEX "RadiologyResult_status_idx"; ALTER TABLE "RadiologyResult"
--   DROP COLUMN "verifiedById", DROP COLUMN "status"; hapus nilai enum
--   RADIOLOGY_RESULT_VERIFY (butuh rebuild enum), lalu hapus baris migrasi ini dari
--   _prisma_migrations. Tidak dieksekusi di fase ini.
-- =============================================================================

-- Jejak audit verifikasi radiologi (pola sama dengan LAB_RESULT_VERIFY).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RADIOLOGY_RESULT_VERIFY' BEFORE 'OTHER';

-- Status hasil radiologi: rantai PENDING → VERIFIED → APPROVED (enum reuse Lab).
ALTER TABLE "RadiologyResult" ADD COLUMN IF NOT EXISTS "status" "LabResultStatus" NOT NULL DEFAULT 'PENDING';

-- Aktor validasi hasil radiologi (identitas SSO; lokal bila dipetakan).
ALTER TABLE "RadiologyResult" ADD COLUMN IF NOT EXISTS "verifiedById" TEXT;

-- Indeks baca aturan "tersedia" (hanya APPROVED) untuk konsumen hilir.
CREATE INDEX IF NOT EXISTS "RadiologyResult_status_idx" ON "RadiologyResult"("status");

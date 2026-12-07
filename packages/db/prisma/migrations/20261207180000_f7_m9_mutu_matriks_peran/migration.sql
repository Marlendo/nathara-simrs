-- =============================================================================
-- [F7] M9 Penunjang Lainnya + Dashboard Mutu + Matriks peran klinis.
-- Master: tahap 7 ("Pemeriksaan Lainnya" ekstensibel [SUMBER]) + tahap 13
-- (Mutu [SUMBER]) + roadmap sa_simrs_0006 Fase 7 (AC-1..5).
-- ADITIF SAJA: ADD VALUE enum + CREATE TABLE/INDEX/FK. NOL drop, NOL update/delete
-- data, NOL backfill, NOL seed demo, NOL perubahan auth/guard/sesi.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG18
-- (kompat PG16→18: ADD VALUE IF NOT EXISTS + CREATE ... IF NOT EXISTS).
--
-- Check-dulu 2026-12-07 (SELECT saja): cluster Up (healthy) + pg_isready OK +
--   DB `simrs` ADA + role `simrs_app` ADA + baris teratas _prisma_migrations =
--   20261207170000_f6_billing_tunggal_resume.
--
-- Keputusan desain (turunan SSOT, BUKAN requirement klinis baru):
--   * Kategori "Lainnya" = TEKS BEBAS di katalog → tipe baru = baris baru,
--     tanpa enum/kode baru per tipe (AC-1). Lingkup awal DITAHAN pemilik (§8 celah 16).
--   * Rantai hasil reuse LabResultStatus PENDING→VERIFIED→APPROVED (pola F4),
--     bukan enum baru. Hanya APPROVED yang "tersedia" untuk konsumen hilir.
--   * Indikator mutu = DEFINISI SAJA, tanpa nilai/angka.isActive=false sampai
--     pemilik/komite mutu menetapkan (§8 celah 15) → dashboard jujur "belum ditetapkan".
--   * Matriks peran = registry kode (route × role), TIDAK ada tabel baru: peran
--     dibaca dari UserRole/Role yang sudah ADA, di atas guard SSO kanonis.
--   * Tarif penunjang DITAHAN — sengaja TIDAK ada kolom harga di katalog.
--
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   DROP TABLE "QualityIndicator", "SupportExamOrder", "SupportExamCatalog";
--   nilai 'OTHER_SUPPORT' pada "ClinicalOrderType" DITAHAN (penghapusan nilai enum
--   butuh rebuild + approval), lalu hapus baris migrasi ini dari _prisma_migrations.
--   NONE dari perintah rollback dieksekusi di fase ini.
-- =============================================================================

-- [F7 / AC-1] Satu tipe order baru di mekanisme bersama F3 (kategori tetap data).
ALTER TYPE "ClinicalOrderType" ADD VALUE IF NOT EXISTS 'OTHER_SUPPORT' AFTER 'MEDICAL_ACTION';

-- Katalog penunjang ekstensibel: kategori teks bebas, tenansi RS, tanpa tarif.
CREATE TABLE IF NOT EXISTS "SupportExamCatalog" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "hospitalId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupportExamCatalog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupportExamCatalog_code_hospitalId_key"
    ON "SupportExamCatalog"("code", "hospitalId");
CREATE INDEX IF NOT EXISTS "SupportExamCatalog_hospitalId_idx"
    ON "SupportExamCatalog"("hospitalId");
CREATE INDEX IF NOT EXISTS "SupportExamCatalog_category_idx"
    ON "SupportExamCatalog"("category");

ALTER TABLE "SupportExamCatalog" ADD CONSTRAINT "SupportExamCatalog_hospitalId_fkey"
    FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Order + hasil generik: satu ClinicalOrder (F3) + satu baris hasil (pola F4).
CREATE TABLE IF NOT EXISTS "SupportExamOrder" (
    "id" TEXT NOT NULL,
    "clinicalOrderId" TEXT,
    "visitId" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "status" "LabResultStatus" NOT NULL DEFAULT 'PENDING',
    "resultText" TEXT,
    "resultFileUrl" TEXT,
    "resultedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "verifiedBySub" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupportExamOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupportExamOrder_clinicalOrderId_key"
    ON "SupportExamOrder"("clinicalOrderId");
CREATE INDEX IF NOT EXISTS "SupportExamOrder_visitId_idx"
    ON "SupportExamOrder"("visitId");
CREATE INDEX IF NOT EXISTS "SupportExamOrder_catalogId_idx"
    ON "SupportExamOrder"("catalogId");
CREATE INDEX IF NOT EXISTS "SupportExamOrder_status_idx"
    ON "SupportExamOrder"("status");

ALTER TABLE "SupportExamOrder" ADD CONSTRAINT "SupportExamOrder_clinicalOrderId_fkey"
    FOREIGN KEY ("clinicalOrderId") REFERENCES "ClinicalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SupportExamOrder" ADD CONSTRAINT "SupportExamOrder_visitId_fkey"
    FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupportExamOrder" ADD CONSTRAINT "SupportExamOrder_catalogId_fkey"
    FOREIGN KEY ("catalogId") REFERENCES "SupportExamCatalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- [F7 / AC-2] Kerangka indikator mutu — definisi tanpa angka; NOL seed.
CREATE TABLE IF NOT EXISTS "QualityIndicator" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "definition" TEXT,
    "source" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "QualityIndicator_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "QualityIndicator_code_key"
    ON "QualityIndicator"("code");
CREATE INDEX IF NOT EXISTS "QualityIndicator_isActive_idx"
    ON "QualityIndicator"("isActive");

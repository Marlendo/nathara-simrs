-- =============================================================================
-- [F5] Penutupan Kunjungan — Pulang • Discharge • Rujukan + end visit terjaga.
-- ADITIF SAJA: CREATE TYPE + ADD COLUMN + CREATE TABLE/INDEX + ADD VALUE enum audit.
-- NOL drop, NOL update/delete data, NOL backfill, NOL seed demo, NOL data prod diubah.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG18.
-- Check-dulu 2026-12-07: cluster Up + pg_isready OK + DB/role ADA + F1..F4 applied
--   (20261207150000_f4_validasi_hasil = baris teratas _prisma_migrations).
-- Enum HANYA membedakan 3 bentuk keluaran. Beda Pulang vs Discharge, rujukan
--   internal/eksternal, format surat, kriteria tutup final = DITAHAN pemilik dokumen
--   (roadmap Fase 5 DITAHAN #1..#3) — TIDAK ada requirement klinis baru di sini.
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   DROP TABLE "VisitClosure"; DROP INDEX "Visit_closureType_idx";
--   ALTER TABLE "Visit" DROP COLUMN "closureType"; DROP TYPE "VisitClosureType";
--   hapus nilai VISIT_CLOSURE/VISIT_END dari "AuditAction" (butuh rebuild enum),
--   lalu hapus baris migrasi ini dari _prisma_migrations. TIDAK dieksekusi di fase ini.
-- =============================================================================

-- Bentuk keluaran penutupan (tahap 9: Pulang • Discharge • Rujukan).
CREATE TYPE "VisitClosureType" AS ENUM ('PULANG', 'DISCHARGE', 'RUJUKAN');

-- Penanda di Visit: NULL = belum ada penutupan eksplisit. Diisi endpoint F5 saja.
ALTER TABLE "Visit" ADD COLUMN IF NOT EXISTS "closureType" "VisitClosureType";

-- Rekam penutupan eksplisit: satu per Visit, aktor = identitas SSO kanonis.
CREATE TABLE IF NOT EXISTS "VisitClosure" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "type" "VisitClosureType" NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "destination" TEXT,
    "notes" TEXT,
    "actorSub" TEXT,
    "actorLocalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "VisitClosure_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VisitClosure_visitId_key" ON "VisitClosure"("visitId");
CREATE INDEX IF NOT EXISTS "VisitClosure_type_idx" ON "VisitClosure"("type");
CREATE INDEX IF NOT EXISTS "VisitClosure_closedAt_idx" ON "VisitClosure"("closedAt");
CREATE INDEX IF NOT EXISTS "Visit_closureType_idx" ON "Visit"("closureType");

ALTER TABLE "VisitClosure" ADD CONSTRAINT "VisitClosure_visitId_fkey"
    FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Jejak audit penutupan + end (pola sama dengan LAB_RESULT_VERIFY / RADIOLOGY_RESULT_VERIFY).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VISIT_CLOSURE' BEFORE 'OTHER';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VISIT_END' BEFORE 'OTHER';

-- =============================================================================
-- [F8] ETL / Data Mart / Analitik Keputusan + status PACS.
-- Master: tahap 11 (DB Operasional [SUMBER]) + 12 (Pengolahan Data) + 13
-- (Pelayanan•Keuangan•Mutu•Analitik) + 14 (Monitoring, Evaluasi, Strategi)
-- + roadmap sa_simrs_0006 Fase 8 (AC-1..5), pm_simrs_0009 M13–M16.
--
-- ADITIF SAJA: CREATE TABLE/INDEX/FK pada tabel BARU. NOL drop/alter tabel lama,
-- NOL update/delete/backfill data, NOL seed demo, NOL perubahan auth/guard/sesi.
-- Cluster SENTRAL staging-postgres-18 / DB `simrs` / role `simrs_app`. Prisma 6 / PG18
-- (kompat PG16→18: CREATE ... IF NOT EXISTS, tipa data standar, tanpa EXTENSION baru).
--
-- Check-dulu 2026-12-07 (SELECT saja): cluster Up (healthy) + pg_isready OK +
--   DB `simrs` ADA + role `simrs_app` ADA + baris teratas _prisma_migrations =
--   20261207180000_f7_m9_mutu_matriks_peran.
--
-- Keputusan desain (turunan SSOT, BUKAN requirement klinis baru):
--   * Mart = sumber TUNGGAL dashboard (AC-2). ETL menulis; dashboard hanya membaca.
--     Bila mart kosong/gagal → 503 eksplisit, TANPA jatuh ke query operasional.
--   * Idempotensi = unique (hospitalId, businessDate, groupCode, metricCode,
--     dimension) + unique runKey; retry H-1 menimpa fakta yang SAMA, bukan menambah.
--   * `dimension` NOT NULL DEFAULT 'ALL': NULL ganda di unique index PG tidak
--     menjamin idempotensi, maka agregat tanpa dimensi memakai 'ALL'.
--   * NOL angka indikator final: `value` adalah agregasi operasional nyata dengan
--     label unit; paket indikator manajemen DITAHAN pemilik (§8 celah 15).
--   * Backfill historis DILARANG tanpa persetujuan + backup + jendela henti.
--
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   DROP TABLE IF EXISTS "MartDailyFact", "MartEtlRun";
--   lalu hapus baris migrasi ini dari _prisma_migrations.
--   NONE dari perintah rollback dieksekusi di fase ini.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "MartEtlRun" (
    "id" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "sources" TEXT NOT NULL,
    "sourceRows" INTEGER NOT NULL DEFAULT 0,
    "writtenRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "actorSub" TEXT,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "MartEtlRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MartEtlRun_runKey_key" ON "MartEtlRun"("runKey");
CREATE INDEX IF NOT EXISTS "MartEtlRun_status_finishedAt_idx" ON "MartEtlRun"("status", "finishedAt");
CREATE INDEX IF NOT EXISTS "MartEtlRun_windowStart_windowEnd_idx" ON "MartEtlRun"("windowStart", "windowEnd");

CREATE TABLE IF NOT EXISTS "MartDailyFact" (
    "id" TEXT NOT NULL,
    "hospitalId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "groupCode" TEXT NOT NULL,
    "metricCode" TEXT NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT 'ALL',
    "value" DECIMAL(18,2) NOT NULL,
    "unit" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MartDailyFact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MartDailyFact_hospitalId_businessDate_groupCode_metricCode_dimension_key"
    ON "MartDailyFact"("hospitalId", "businessDate", "groupCode", "metricCode", "dimension");
CREATE INDEX IF NOT EXISTS "MartDailyFact_groupCode_businessDate_idx" ON "MartDailyFact"("groupCode", "businessDate");
CREATE INDEX IF NOT EXISTS "MartDailyFact_runId_idx" ON "MartDailyFact"("runId");
CREATE INDEX IF NOT EXISTS "MartDailyFact_businessDate_idx" ON "MartDailyFact"("businessDate");

ALTER TABLE "MartDailyFact" ADD CONSTRAINT "MartDailyFact_runId_fkey"
    FOREIGN KEY ("runId") REFERENCES "MartEtlRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

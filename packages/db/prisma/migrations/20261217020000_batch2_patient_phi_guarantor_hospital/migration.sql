-- =============================================================================
-- [Batch 2 / A] Identitas pasien lengkap + PHI — MURNI ADITIF.
-- NOL drop column, NOL rename, NOL rewrite tabel, NOL UPDATE data, NOL DELETE.
-- Kompat Postgres 16 -> 18 (cluster SENTRAL aktif: staging-postgres-18 / 18.7).
--
-- Check-dulu SENTRAL (sebelum migrasi):
--   docker ps --filter name=^staging-postgres-18$        -> Up (healthy)
--   docker exec staging-postgres-18 pg_isready -U postgres -> accepting connections
--   DB `simrs` ADA + role `simrs_app` ADA (read-only via information_schema/pg_roles).
--   Migrasi sebelumnya applied: ..._f1_internal_session_principal, ..._f4_rbac_auth_token.
--
-- Kolom plaintext lama (phone/address/birthDate/emergencyContact) sengaja DIPERTANKAN:
--   berhenti ditulis oleh service, di-NULL-kan oleh backfill terpisah (dry-run default).
--   Drop menyusul di fase terpisah setelah backup + approval human.
--
-- Rollback (MANUAL, butuh backup + approval human — DILARANG otomatis):
--   ALTER TABLE "Patient" DROP CONSTRAINT "Patient_guarantorId_fkey";
--   DROP INDEX "Patient_guarantorId_idx", "Patient_phoneBlindIndex_idx",
--             "Patient_nikBlindIndex_hospitalId_key";
--   ALTER TABLE "Patient" DROP COLUMN "guarantorId", "phoneBlindIndex",
--                                 "emergencyContactEncrypted";
--   (nilai enum `PATIENT_READ` TIDAK bisa dihapus dengan aman — dibiarkan, tidak dipakai.)
--   lalu hapus baris migrasi ini dari `_prisma_migrations` hanya lewat prosedur DevOps.
-- =============================================================================

-- AlterTable: kolom nullable — baris existing tetap aman, tidak ada backfill di sini.
ALTER TABLE "Patient"
    ADD COLUMN "phoneBlindIndex" TEXT,
    ADD COLUMN "emergencyContactEncrypted" TEXT,
    ADD COLUMN "guarantorId" TEXT;

-- CreateIndex: NIK unik per RS (K2). Nullable → beberapa baris lama boleh NULL.
CREATE UNIQUE INDEX "Patient_nikBlindIndex_hospitalId_key" ON "Patient"("nikBlindIndex", "hospitalId");
CREATE INDEX "Patient_phoneBlindIndex_idx" ON "Patient"("phoneBlindIndex");
CREATE INDEX "Patient_guarantorId_idx" ON "Patient"("guarantorId");

-- AddForeignKey: penjamin dihapus → pasien tetap ada (guarantorId jadi NULL).
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_guarantorId_fkey"
    FOREIGN KEY ("guarantorId") REFERENCES "Guarantor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddValue enum audit (idempotent, kompat PG16/18).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PATIENT_READ' BEFORE 'OTHER';

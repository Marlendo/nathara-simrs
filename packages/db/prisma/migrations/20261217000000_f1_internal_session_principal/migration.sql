-- =============================================================================
-- [F1 internal auth] Principal internal + sesi cookie terpisah.
-- ADITIF SAJA: 2 kolom nullable + 1 index btree. NOL drop, NOL update data,
-- NOL extension/tipe baru → portabel postgres:16 → 18 (cluster sentral 18.7).
-- UserSession dipakai ulang:
--   refreshToken      = SHA-256 hex token opaque (semantik lama, nama TIDAK diubah),
--   expiresAt         = idle expiry (sliding),
--   absoluteExpiresAt = batas absolut (TIDAK sliding),
--   lastUsedAt        = throttle tulis sliding.
-- Check-dulu sentral (SEBELUM deploy): staging-postgres-18 Up + pg_isready + DB
-- simrs/role simrs_app ADA. Bila DOWN/hilang → STOP + eskalasi PM/DevOps.
-- Catatan: baris RenameIndex MartDailyFact yang muncul di `prisma migrate diff`
-- adalah drift schema lama, BUKAN bagian F1 — sengaja TIDAK disertakan.
-- =============================================================================

-- AlterTable
ALTER TABLE "UserSession" ADD COLUMN     "lastUsedAt" TIMESTAMP(3),
ADD COLUMN     "absoluteExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

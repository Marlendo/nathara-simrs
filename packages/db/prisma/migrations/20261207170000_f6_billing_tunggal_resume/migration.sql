-- =============================================================================
-- [F6] Billing Tunggal + Resume RME + ikatan kasir↔RME (tahap 9 → 10).
-- ADITIF SAJA: CREATE TABLE/INDEX + ADD VALUE enum audit + trigger pembeku.
-- NOL drop data, NOL update/delete data, NOL backfill, NOL seed demo.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG18
-- (kompat PG16→18: hanya CREATE OR REPLACE TRIGGER/FUNCTION + ADD VALUE IF NOT EXISTS).
--
-- Check-dulu 2026-12-07 (SELECT saja): cluster Up (healthy) + pg_isready OK +
--   DB `simrs` ADA + role `simrs_app` ADA + baris teratas _prisma_migrations =
--   20261207160000_f5_penutupan_kunjungan. Jumlah baris: Billing=0,
--   BillingItemV2=0, Payment=0, MedicalRecord=0, BillingInvoice=0, Visit-ended=0.
--
-- Putusan teknis F6 (turunan SSOT, bukan requirement klinis baru):
--   [SUMBER] panah tahap 9 (Kasir/Billing + Penutupan) → tahap 10 (RME) di
--   plan/pm_simrs_0009_master_workflow.md + AC-3 roadmap Fase 6 → arah final:
--   tagihan jelas (PAID / tertanggung penjamin) DULU, baru RME FINAL dan resume
--   terbit; pembuatan tagihan butuh RME ADA (DRAFT/IN_PROGRESS). Tidak deadlock.
--   Jalur invoice aktif = BillingInvoice. Billing/BillingItemV2/Payment diarsipkan
--   (dibekukan write) — hapus fisik DITAHAN patch khusus + backup (P4).
--   Isi wajib resume = ringkasan diagnosis+tindakan+resep+hasil APPROVED [SUMBER
--   tahap 10 + link Fase 4]. Detail field klinis final tetap DITAHAN pemilik.
--
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti):
--   DROP TRIGGER trg_simrs_legacy_billing_frozen ON "Billing" (dst.),
--   DROP FUNCTION public.fn_simrs_legacy_billing_frozen(),
--   DROP TABLE "MedicalRecordResume", hapus nilai RESUME_ISSUED dari "AuditAction"
--   (butuh rebuild enum), lalu hapus baris migrasi ini dari _prisma_migrations.
--   NONE dari perintah rollback dieksekusi di fase ini.
-- =============================================================================

-- Resume medis: satu rekam per Visit / per MedicalRecord, terbit saat FINAL.
CREATE TABLE IF NOT EXISTS "MedicalRecordResume" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "medicalRecordId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorSub" TEXT,
    "actorLocalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MedicalRecordResume_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MedicalRecordResume_visitId_key" ON "MedicalRecordResume"("visitId");
CREATE UNIQUE INDEX IF NOT EXISTS "MedicalRecordResume_medicalRecordId_key" ON "MedicalRecordResume"("medicalRecordId");
CREATE INDEX IF NOT EXISTS "MedicalRecordResume_issuedAt_idx" ON "MedicalRecordResume"("issuedAt");

ALTER TABLE "MedicalRecordResume" ADD CONSTRAINT "MedicalRecordResume_visitId_fkey"
    FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MedicalRecordResume" ADD CONSTRAINT "MedicalRecordResume_medicalRecordId_fkey"
    FOREIGN KEY ("medicalRecordId") REFERENCES "MedicalRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Jejak auditResume (pola sama dengan F4/F5).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RESUME_ISSUED' BEFORE 'OTHER';

-- Pembekuan write jalur warisan. BACA (SELECT) masih diperbolehkan, data existing
-- tidak diubah/dihapus. Semua tulisan ditolak dengan pesan gunakan BillingInvoice.
CREATE OR REPLACE FUNCTION public.fn_simrs_legacy_billing_frozen()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
    RAISE EXCEPTION
        'Jalur billing warisan (Billing/BillingItemV2/Payment) dibekukan Fase 6 — gunakan BillingInvoice';
END;
$fn$;

CREATE OR REPLACE TRIGGER trg_simrs_legacy_billing_frozen
BEFORE INSERT OR UPDATE OR DELETE ON "Billing"
FOR EACH ROW EXECUTE FUNCTION public.fn_simrs_legacy_billing_frozen();

CREATE OR REPLACE TRIGGER trg_simrs_legacy_itemv2_frozen
BEFORE INSERT OR UPDATE OR DELETE ON "BillingItemV2"
FOR EACH ROW EXECUTE FUNCTION public.fn_simrs_legacy_billing_frozen();

CREATE OR REPLACE TRIGGER trg_simrs_legacy_payment_frozen
BEFORE INSERT OR UPDATE OR DELETE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION public.fn_simrs_legacy_billing_frozen();

-- =============================================================================
-- [F2] Penjamin: master minimal + relasi Visit(tahap 2) → BillingInvoice(tahap 9)
-- ADITIF SAJA: CREATE TABLE + ADD COLUMN nullable + index + FK. NOL drop, NOL update data.
-- Cluster SENTRAL staging-postgres-18 / DB simrs / role simrs_app. Prisma 6 / PG16→18 kompat.
-- Check-dulu 2026-12-07: cluster Up + pg_isready OK + DB/role ADA + F1 applied
--   + Visit=0 row + BillingInvoice=0 row + tabel Guarantor belum ADA → aman.
-- DITAHAN (§8 celah 10): jenis/kontrak penjamin, integrasi eksternal, aturan wajib/opsional
--   final, dan boleh-tidaknya ganti penjamin di kasir. NULL ditampilkan sementara sebagai
--   UMUM/MANDIRI di API/FE (bukan seed, bukan data baru).
-- PaymentMethod.BPJS/INSURANCE TIDAK diubah — Penjamin = pihak penanggung, bukan cara bayar.
-- Rollback (MANUAL, DILARANG otomatis — butuh approval + backup + jendela henti): lepas FK
--   Visit_guarantorId_fkey & BillingInvoice_guarantorId_fkey, drop kedua kolom guarantorId,
--   drop tabel Guarantor + indeksnya, lalu hapus baris migrasi ini dari _prisma_migrations.
--   Tidak dieksekusi di fase ini; seluruh operasi di file ini bersifat aditif.
-- =============================================================================

-- CreateTable: master Penjamin (kode + nama; hospital scope = teknis multi-tenant).
CREATE TABLE "Guarantor" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hospitalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guarantor_pkey" PRIMARY KEY ("id")
);

-- AlterTable: kolom nullable — tidak ada backfill, tidak ada data existing yang berubah.
ALTER TABLE "Visit" ADD COLUMN "guarantorId" TEXT;
ALTER TABLE "BillingInvoice" ADD COLUMN "guarantorId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Guarantor_code_hospitalId_key" ON "Guarantor"("code", "hospitalId");
CREATE INDEX "Guarantor_hospitalId_idx" ON "Guarantor"("hospitalId");
CREATE INDEX "Visit_guarantorId_idx" ON "Visit"("guarantorId");
CREATE INDEX "BillingInvoice_guarantorId_idx" ON "BillingInvoice"("guarantorId");

-- AddForeignKey: SET NULL bila master dihapus → visit/invoice tetap ada (jatuh ke UMUM/MANDIRI).
ALTER TABLE "Guarantor" ADD CONSTRAINT "Guarantor_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_guarantorId_fkey" FOREIGN KEY ("guarantorId") REFERENCES "Guarantor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_guarantorId_fkey" FOREIGN KEY ("guarantorId") REFERENCES "Guarantor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

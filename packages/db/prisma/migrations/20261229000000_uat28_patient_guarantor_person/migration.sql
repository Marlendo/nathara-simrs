-- UAT 28 Des 2026 (D7): penjamin orang lain per-pasien (aditif, nullable, tanpa backfill/index).
-- Kompatibel PostgreSQL 16 → 18 (ADD COLUMN TEXT polos).
ALTER TABLE "Patient" ADD COLUMN "guarantorPersonName" TEXT;
ALTER TABLE "Patient" ADD COLUMN "guarantorPersonPhoneEncrypted" TEXT;
ALTER TABLE "Patient" ADD COLUMN "guarantorPersonAddressEncrypted" TEXT;

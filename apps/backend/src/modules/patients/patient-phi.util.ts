/**
 * @file patient-phi.util.ts
 * @path apps/backend/src/modules/patients/patient-phi.util.ts
 * @description [Batch 2 / A] Utilitas PHI pasien: validasi NIK, masking summary,
 *   dekripsi detail fail-closed. TIDAK pernah mengembalikan ciphertext/plaintext PHI
 *   ke response list. NILAI PHI tidak pernah ditulis ke log/audit.
 * @see plan/sa_simrs_0021_batch2.md §1 (A.1, A.4)
 */

import { BadRequestException } from "@nestjs/common";

import type { EncryptionService } from "../encryption/encryption.service";

/** NIK wajib 16 digit angka (K1). */
export const NIK_REGEX = /^\d{16}$/;
/** Telepon opsional: 1–13 digit angka bila terisi (D9). */
export const PHONE_REGEX = /^\d{1,13}$/;

/** Field yang dienkripsi dan masuk metadata audit `PATIENT_READ` (nama saja, tanpa nilai). */
export const PHI_FIELDS = [
  "nik",
  "phone",
  "address",
  "dob",
  "emergencyContact",
  "guarantorPersonName",
  "guarantorPersonPhoneEncrypted",
  "guarantorPersonAddressEncrypted"
] as const;

export function assertNik(nik: string | undefined | null): string {
  const digits = (nik ?? "").trim();
  if (!NIK_REGEX.test(digits)) {
    throw new BadRequestException("NIK wajib 16 digit angka");
  }
  return digits;
}

export function assertPhone(value: string | undefined | null): string | null {
  const phone = (value ?? "").trim();
  if (!phone) return null;
  if (!PHONE_REGEX.test(phone)) {
    throw new BadRequestException("Telepon hanya boleh angka, maksimal 13 digit");
  }
  return phone;
}

/** Tanggal lahir tidak boleh melebihi hari kalender Jakarta (UAT item 10). */
export function assertBirthDate(value: string | undefined | null, todayJakarta: string): string | null {
  const dob = (value ?? "").trim();
  if (!dob) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new BadRequestException("Tanggal lahir tidak valid");
  if (dob > todayJakarta) throw new BadRequestException("Tanggal lahir tidak boleh melebihi hari ini");
  return dob;
}

/** Masking dengan menyembunyikan semua karakter kecuali N digit terakhir. */
export function maskTail(value?: string | null, tail = 4): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  if (raw.length <= tail) return "•".repeat(raw.length);
  return `${"•".repeat(raw.length - tail)}${raw.slice(-tail)}`;
}

/** Alamat dipotong (potongan awal saja) — tidak menampilkan alamat lengkap di list. */
export function maskAddress(value?: string | null, head = 8): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  return raw.length <= head ? raw : `${raw.slice(0, head)}…`;
}

/** Umur (tahun) dari ISO date; null bila kosong/tidak valid. */
export function ageFromIso(value?: string | null): number | null {
  if (!value) return null;
  const born = new Date(value);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - born.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 ? age : null;
}

/** Bentuk baris minimal yang dibutuhkan serializer (ciphertext hanya dipakai internal). */
export type PatientPhiRow = {
  id: string;
  mrn: string;
  name: string;
  gender: string;
  bloodType: string | null;
  allergies: string[];
  nikEncrypted: string | null;
  phoneEncrypted: string | null;
  addressEncrypted: string | null;
  dateOfBirthEncrypted: string | null;
  emergencyContactEncrypted: string | null;
  hospitalId: string;
  guarantorId: string | null;
  guarantor: { id: string; code: string; name: string } | null;
  guarantorPersonName: string | null;
  guarantorPersonPhoneEncrypted: string | null;
  guarantorPersonAddressEncrypted: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Summary LIST — selalu masked. Tidak ada field ciphertext/plaintext PHI. */
export function toPatientSummary(row: PatientPhiRow, encryption: EncryptionService) {
  const nik = encryption.decryptOptional(row.nikEncrypted);
  const phone = encryption.decryptOptional(row.phoneEncrypted);
  const address = encryption.decryptOptional(row.addressEncrypted);
  const dob = encryption.decryptOptional(row.dateOfBirthEncrypted);
  const emergencyContact = encryption.decryptOptional(row.emergencyContactEncrypted);
  // [F-04] List hanya nama + ekor telepon termask; alamat & telepon penuh TIDAK ikut.
  const guarantorPersonPhone = encryption.decryptOptional(row.guarantorPersonPhoneEncrypted);
  return {
    id: row.id,
    mrn: row.mrn,
    name: row.name,
    gender: row.gender,
    age: ageFromIso(dob),
    bloodType: row.bloodType,
    allergies: row.allergies,
    nikMasked: maskTail(nik),
    phoneMasked: maskTail(phone),
    addressMasked: maskAddress(address),
    emergencyContactMasked: maskTail(emergencyContact),
    guarantor: row.guarantor ? { id: row.guarantor.id, code: row.guarantor.code, name: row.guarantor.name } : null,
    guarantorPersonName: row.guarantorPersonName ?? null,
    guarantorPersonPhoneMasked: maskTail(guarantorPersonPhone),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/** Detail — nilai penuh hanya untuk `patients.read` + audit `PATIENT_READ` sukses. */
export function toPatientDetail(row: PatientPhiRow, encryption: EncryptionService) {
  const dob = encryption.decryptOptional(row.dateOfBirthEncrypted);
  const encryptedPhone = encryption.decryptOptional(row.phoneEncrypted);
  const encryptedAddress = encryption.decryptOptional(row.addressEncrypted);
  const encryptedContact = encryption.decryptOptional(row.emergencyContactEncrypted);
  return {
    id: row.id,
    mrn: row.mrn,
    nik: encryption.decryptOptional(row.nikEncrypted) ?? null,
    name: row.name,
    gender: row.gender,
    birthDate: dob ? dob.slice(0, 10) : null,
    bloodType: row.bloodType,
    allergies: row.allergies,
    emergencyContact: encryptedContact ?? null,
    phone: encryptedPhone ?? null,
    address: encryptedAddress ?? null,
    guarantorId: row.guarantorId,
    guarantor: row.guarantor ? { id: row.guarantor.id, code: row.guarantor.code, name: row.guarantor.name } : null,
    guarantorPersonName: row.guarantorPersonName ?? null,
    guarantorPersonPhone: encryption.decryptOptional(row.guarantorPersonPhoneEncrypted) ?? null,
    guarantorPersonAddress: encryption.decryptOptional(row.guarantorPersonAddressEncrypted) ?? null,
    hospitalId: row.hospitalId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

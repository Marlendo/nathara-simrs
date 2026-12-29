/**
 * @file create-patient.dto.ts
 * @path apps/backend/src/modules/patients/dto/create-patient.dto.ts
 * @description [Batch 2 / A + UAT 28 Des 2026] DTO create pasien: NIK 16 digit,
 *   gender MALE/FEMALE, DOB ≤ hari ini, telepon digit 1–13, penjamin orang eksklusif.
 *   `mrn` opsional & diabaikan saat create (server generate MRN+6 digit per RS).
 */

import { BloodType, Gender } from "@prisma/client";
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf
} from "class-validator";

export class CreatePatientDto {
  /** Diabaikan saat create; tetap valid bila dikirim pada update. */
  @IsOptional()
  @IsString()
  @MinLength(3, { message: "No. RM minimal 3 karakter" })
  mrn?: string;

  @IsString()
  @MinLength(2, { message: "Nama minimal 2 karakter" })
  name!: string;

  /** K1 — wajib 16 digit angka. Service mengulang validasi (assertNik). */
  @Matches(/^\d{16}$/, { message: "NIK wajib 16 digit angka" })
  nik!: string;

  /** UAT D8 — create hanya MALE/FEMALE; OTHER lama di-grandfather saat edit. */
  @IsEnum(Gender, { message: "Jenis kelamin wajib diisi (MALE/FEMALE)" })
  gender!: Gender;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsEnum(BloodType)
  bloodType?: BloodType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  allergies?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  emergencyContact?: string;

  @IsOptional()
  @ValidateIf((obj?: CreatePatientDto) => typeof obj?.phone === "string" && obj.phone.trim().length > 0)
  @Matches(/^\d{1,13}$/, { message: "Telepon hanya boleh angka, maksimal 13 digit" })
  @MaxLength(13)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @IsString()
  guarantorId?: string;

  /** [D7] Penjamin orang lain — eksklusif dengan guarantorId. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  guarantorPersonName?: string;

  @IsOptional()
  @ValidateIf(
    (obj?: CreatePatientDto) =>
      typeof obj?.guarantorPersonPhone === "string" && obj.guarantorPersonPhone.trim().length > 0
  )
  @Matches(/^\d{1,13}$/, { message: "Telepon hanya boleh angka, maksimal 13 digit" })
  @MaxLength(13)
  guarantorPersonPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  guarantorPersonAddress?: string;

  /** Diterima agar service dapat menolak 403 untuk principal internal (bukan di-strip pipe). */
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

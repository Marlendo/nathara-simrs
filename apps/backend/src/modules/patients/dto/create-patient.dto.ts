/**
 * @file create-patient.dto.ts
 * @path apps/backend/src/modules/patients/dto/create-patient.dto.ts
 * @description [Batch 2 / A] DTO create pasien lengkap: NIK + gender WAJIB,
 *   field PHI opsional terenkripsi di service. `hospitalId` hanya untuk ADMIN_SSO.
 * @see plan/sa_simrs_0021_batch2.md §1 A.1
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
  MinLength
} from "class-validator";

export class CreatePatientDto {
  @IsString()
  @MinLength(3, { message: "No. RM minimal 3 karakter" })
  mrn!: string;

  @IsString()
  @MinLength(2, { message: "Nama minimal 2 karakter" })
  name!: string;

  /** K1 — wajib 16 digit angka. Service mengulang validasi (assertNik) untuk defense-in-depth. */
  @Matches(/^\d{16}$/, { message: "NIK wajib 16 digit angka" })
  nik!: string;

  /** K1 — gender wajib saat create. */
  @IsEnum(Gender, { message: "Jenis kelamin wajib diisi (MALE/FEMALE/OTHER)" })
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
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @IsString()
  guarantorId?: string;

  /** Diterima agar service dapat menolak 403 untuk principal internal (bukan di-strip pipe). */
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

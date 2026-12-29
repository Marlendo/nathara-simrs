/**
 * @file create-doctor.dto.ts
 * @path apps/backend/src/modules/doctors/dto/create-doctor.dto.ts
 * @description DTO validasi request doctors: kode diabaikan saat create (auto DR+3 digit),
 *   telepon digit 1–13 bila terisi (D1/D9).
 */

import { IsOptional, IsString, Matches, MaxLength, ValidateIf } from "class-validator";

export class CreateDoctorDto {
  /** Diterima untuk kompatibilitas klien; service SELALU menghasilkan kode otomatis. */
  @IsOptional()
  @IsString()
  code?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @ValidateIf((obj?: CreateDoctorDto) => typeof obj?.phone === "string" && obj.phone.trim().length > 0)
  @Matches(/^\d{1,13}$/, { message: "Telepon hanya boleh angka, maksimal 13 digit" })
  @MaxLength(13)
  phone?: string;
}

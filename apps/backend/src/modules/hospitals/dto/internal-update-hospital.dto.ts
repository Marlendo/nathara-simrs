/**
 * @file internal-update-hospital.dto.ts
 * @path apps/backend/src/modules/hospitals/dto/internal-update-hospital.dto.ts
 * @description [SA-SIMRS-0027 / sec F-3, F-4] DTO ketat untuk
 *   PATCH /v1/auth/internal/hospital (pintu internal HOSPITAL_ADMIN).
 *   HANYA 4 field kontak institusi; trim SEBELUM validator agar input
 *   berisi spasi saja tidak lolos @MinLength/@Matches. Global ValidationPipe
 *   (whitelist + forbidNonWhitelisted) menolak id/hospitalId/code/status/
 *   settings/logoUrl dengan 400. NOL dependency baru.
 * @see plan/sa_simrs_0027_hospital_profile.md §API/DB Contract 2
 * @see plan/sec_simrs_0027_hospital_profile.md (F-3, F-4)
 */

import { Transform } from "class-transformer";
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

export class InternalUpdateHospitalDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3, { message: "Nama RS minimal 3 karakter" })
  @MaxLength(120, { message: "Nama RS maksimal 120 karakter" })
  name?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(5, { message: "Alamat minimal 5 karakter" })
  @MaxLength(255, { message: "Alamat maksimal 255 karakter" })
  address?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(8, { message: "Telepon minimal 8 karakter" })
  @MaxLength(20, { message: "Telepon maksimal 20 karakter" })
  @Matches(/^(?=(?:.*[0-9]){8,})[0-9+()\-\s]+$/, {
    message: "Telepon harus berisi minimal 8 digit angka"
  })
  phone?: string;

  @IsOptional()
  @Transform(trimString)
  @IsEmail({}, { message: "Email RS tidak valid" })
  @MaxLength(120, { message: "Email maksimal 120 karakter" })
  email?: string;
}

/**
 * @file internal-update-staff.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-update-staff.dto.ts
 * @description [SA-SIMRS-0028 / D4; SA-SIMRS-0030] DTO ketat untuk
 *   PUT /v1/auth/internal/staff/:id (pintu internal HOSPITAL_ADMIN).
 *   HANYA nama, email, status, dan SATU roleKey (string tunggal).
 *   Global ValidationPipe (whitelist + forbidNonWhitelisted) menolak
 *   seluruh field di luar allow-list → 400.
 * @see plan/sa_simrs_0030_role_edit_staff.md §API/DB Contract C
 */

import { Transform } from "class-transformer";
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf
} from "class-validator";

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

const trimLowerString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

export class InternalUpdateStaffDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2, { message: "Nama minimal 2 karakter" })
  @MaxLength(120, { message: "Nama maksimal 120 karakter" })
  name?: string;

  @IsOptional()
  @Transform(trimLowerString)
  @IsEmail({}, { message: "Email tidak valid" })
  @MaxLength(120, { message: "Email maksimal 120 karakter" })
  email?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "DISABLED"])
  status?: "ACTIVE" | "DISABLED";

  /** [SA-SIMRS-0030] SATU peran opsional; null/array/kosong ditolak 400 DTO. */
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  roleKey?: string;
}

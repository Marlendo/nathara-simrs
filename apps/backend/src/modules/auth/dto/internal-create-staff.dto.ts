/**
 * @file internal-create-staff.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-create-staff.dto.ts
 * @description [SA-SIMRS-0028 / sec F-1, F-2] DTO ketat untuk
 *   POST /v1/auth/internal/staff (pintu internal HOSPITAL_ADMIN).
 *   HANYA email, nama, roleKeys. Trim/lowercase SEBELUM validator;
 *   global ValidationPipe (whitelist + forbidNonWhitelisted) menolak
 *   hospitalId/departmentId/status/password/supabaseSub/field asing → 400.
 *   Role divalidasi UNCONDITIONAL di service (bukan silent-filter).
 * @see plan/sa_simrs_0028_staff_tenant_users.md §API/DB Contract B
 */

import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsString,
  MaxLength,
  MinLength
} from "class-validator";

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

const trimLowerString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

const normalizeRoleKeys = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? [...new Set(value.map((key) => (typeof key === "string" ? key.trim() : key)))]
    : value;

export class InternalCreateStaffDto {
  @Transform(trimLowerString)
  @IsEmail({}, { message: "Email tidak valid" })
  @MaxLength(120, { message: "Email maksimal 120 karakter" })
  email!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2, { message: "Nama minimal 2 karakter" })
  @MaxLength(120, { message: "Nama maksimal 120 karakter" })
  name!: string;

  @Transform(normalizeRoleKeys)
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  roleKeys!: string[];
}

/**
 * @file internal-update-staff.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-update-staff.dto.ts
 * @description [SA-SIMRS-0028 / D4] DTO ketat untuk
 *   PUT /v1/auth/internal/staff/:id (pintu internal HOSPITAL_ADMIN).
 *   HANYA nama, email, status. Global ValidationPipe
 *   (whitelist + forbidNonWhitelisted) menolak hospitalId, roleKeys, roleIds,
 *   departmentId, password, passwordHash, supabaseSub, field asing → 400.
 * @see plan/sa_simrs_0028_staff_tenant_users.md §API/DB Contract C
 */

import { Transform } from "class-transformer";
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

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
}

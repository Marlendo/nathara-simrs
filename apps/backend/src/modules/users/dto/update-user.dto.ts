/**
 * @file update-user.dto.ts
 * @path apps/backend/src/modules/users/dto/update-user.dto.ts
 * @description DTO validasi request users: update-user (class-validator).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { IsArray, IsEmail, IsIn, IsOptional, IsString } from "class-validator";

export class UpdateUserDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  name?: string;

  // [migrasi SSO] password lokal DIHAPUS — identitas via SSO supabase_sub (server abaikan password).

  @IsOptional()
  @IsIn(["ACTIVE", "DISABLED"])
  status?: "ACTIVE" | "DISABLED";

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleKeys?: string[];

  @IsOptional()
  @IsString()
  departmentId?: string | null;

  /**
   * [Batch 2 / K7] Pindah RS. DITERIMA HANYA dari principal ADMIN_SSO
   * (dicek di UsersService, BUKAN di DTO — DTO tidak tahu identitas principal).
   * Principal internal yang mengirim field ini → 403 (bukan diabaikan diam-diam).
   */
  @IsOptional()
  @IsString()
  hospitalId?: string | null;
}

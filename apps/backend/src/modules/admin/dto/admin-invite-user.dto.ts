/**
 * @file admin-invite-user.dto.ts
 * @path apps/backend/src/modules/admin/dto/admin-invite-user.dto.ts
 * @description [F4] DTO undangan akun internal — TANPA password default.
 * @see plan/sa_simrs_0020_f1_contract.md §6.1
 */

import { IsArray, IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class AdminInviteUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleKeys?: string[];

  /** [SA-SIMRS-0024] WAJIB untuk undangan HOSPITAL_ADMIN — service menolak bila kosong (tanpa silent default). */
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

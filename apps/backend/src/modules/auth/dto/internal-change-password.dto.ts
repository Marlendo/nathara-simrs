/**
 * @file internal-change-password.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-change-password.dto.ts
 * @description [F2 internal auth] DTO ganti password akun internal.
 *   Kebijakan 12–128 char + kompleksitas ditegakkan di service (bukan di DTO)
 *   agar pesan error stabil dan TIDAK membocorkan nilai password.
 * @see plan/sa_simrs_0020_f1_contract.md §3.1
 */

import { IsString, MaxLength, MinLength } from "class-validator";

export class InternalChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  newPassword!: string;
}

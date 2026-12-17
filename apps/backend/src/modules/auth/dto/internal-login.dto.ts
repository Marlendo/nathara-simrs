/**
 * @file internal-login.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-login.dto.ts
 * @description [F2 internal auth] DTO login publik pintu internal.
 *   MinLength(1) HANYA untuk input — kebijakan pembuatan (12 char) ada di
 *   internal-password.util.ts. TIDAK ada field hospitalId/role/dari client.
 * @see plan/sa_simrs_0020_f1_contract.md §3.1, §6.1
 */

import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";

export class InternalLoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

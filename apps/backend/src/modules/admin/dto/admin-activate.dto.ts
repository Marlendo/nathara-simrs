/**
 * @file admin-activate.dto.ts
 * @path apps/backend/src/modules/admin/dto/admin-activate.dto.ts
 * @description [F4] DTO publik aktivasi/set password via token sekali pakai.
 */

import { IsString, MaxLength, MinLength } from "class-validator";

export class InternalActivateDto {
  @IsString()
  @MinLength(1)
  token!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  newPassword!: string;
}

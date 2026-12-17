/**
 * @file internal-revoke-session.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-revoke-session.dto.ts
 * @description [F2 internal auth] DTO cabut sesi. Tanpa sessionId = cabut
 *   semua sesi lain milik sendiri (sesi saat ini tetap aktif).
 * @see plan/sa_simrs_0020_f1_contract.md §6.1
 */

import { IsOptional, IsString, MinLength } from "class-validator";

export class InternalRevokeSessionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  sessionId?: string;
}

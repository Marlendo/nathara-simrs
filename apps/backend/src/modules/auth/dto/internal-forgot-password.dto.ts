/**
 * @file internal-forgot-password.dto.ts
 * @path apps/backend/src/modules/auth/dto/internal-forgot-password.dto.ts
 * @description [Batch 2 / C2-b] DTO permintaan tautan reset oleh HOSPITAL_ADMIN.
 *   Memakai userId (bukan email) agar tidak ada enumerasi akun lewat email.
 *   Tenant DAN izin dicek server-side dari sesi, bukan dari body.
 */

import { IsString, MinLength } from "class-validator";

export class InternalForgotPasswordDto {
  @IsString()
  @MinLength(1)
  userId!: string;
}

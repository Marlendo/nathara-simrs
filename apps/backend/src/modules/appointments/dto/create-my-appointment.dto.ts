/**
 * @file create-my-appointment.dto.ts
 * @path apps/backend/src/modules/appointments/dto/create-my-appointment.dto.ts
 * @description DTO validasi request appointments: create-my-appointment (class-validator).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { IsDateString, IsOptional, IsString, Matches } from "class-validator";

export class CreateMyAppointmentDto {
  @IsString()
  doctorId!: string;

  @IsDateString({}, { message: "scheduledAt tidak valid" })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/i, {
    message: "scheduledAt wajib menyertakan zona waktu (contoh: +07:00)"
  })
  scheduledAt!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

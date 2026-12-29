/**
 * @file create-appointment.dto.ts
 * @path apps/backend/src/modules/appointments/dto/create-appointment.dto.ts
 * @description DTO validasi request appointments: create-appointment (class-validator).
 *   `scheduledAt` WAJIB menyertakan offset zona eksplisit (UAT 28 Des 2026).
 */

import { IsDateString, IsOptional, IsString, Matches } from "class-validator";

export class CreateAppointmentDto {
  @IsString()
  patientId!: string;

  @IsString()
  doctorId!: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsDateString({}, { message: "scheduledAt tidak valid" })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/i, {
    message: "scheduledAt wajib menyertakan zona waktu (contoh: +07:00)"
  })
  scheduledAt!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

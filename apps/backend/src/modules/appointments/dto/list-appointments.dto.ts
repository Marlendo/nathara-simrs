/**
 * @file list-appointments.dto.ts
 * @path apps/backend/src/modules/appointments/dto/list-appointments.dto.ts
 * @description Filter janji temu untuk chip jadwal dokter pada tanggal daftar (D5).
 */

import { IsOptional, IsString, Matches } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class ListAppointmentsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  doctorId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Format date wajib YYYY-MM-DD" })
  date?: string;
}

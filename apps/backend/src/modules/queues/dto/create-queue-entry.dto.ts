/**
 * @file create-queue-entry.dto.ts
 * @path apps/backend/src/modules/queues/dto/create-queue-entry.dto.ts
 * @description DTO validasi request queues: create-queue-entry (class-validator).
 *   `date` menerima `YYYY-MM-DD` (tanggal daftar Jakarta) atau datetime ber-offset eksplisit.
 */

import { IsOptional, IsString, Matches } from "class-validator";

export class CreateQueueEntryDto {
  @IsString()
  patientId!: string;

  @IsOptional()
  @IsString()
  doctorId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$|(?:Z|[+-]\d{2}:\d{2})$/i, {
    message: "date wajib YYYY-MM-DD atau ISO dengan zona waktu (contoh: +07:00)"
  })
  date!: string;
}

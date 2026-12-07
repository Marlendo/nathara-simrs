/**
 * @file create-visit.dto.ts
 * @path apps/backend/src/modules/visits/dto/create-visit.dto.ts
 * @description DTO validasi request visits: create-visit (class-validator).
 * [F1] jalur WAJIB — tanpa jalur ValidationPipe global mengembalikan 400.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { VisitJalur } from "@prisma/client";
import { IsEnum, IsOptional, IsString, MaxLength } from "class-validator";


export class CreateVisitDto {
  @IsString()
  patientId!: string;

  @IsString()
  doctorId!: string;

  /** [F1] Tepat satu jalur Rajal/IGD/Ranap — WAJIB untuk Visit baru (AC-1). */
  @IsEnum(VisitJalur, { message: "jalur wajib salah satu: RAJAL, IGD, atau RANAP" })
  jalur!: VisitJalur;

  @IsOptional()
  @IsString()
  appointmentId?: string;

  /** [F1] Poli tujuan eksplisit; default = departemen dokter (AC-2). */
  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  complaint?: string;
}

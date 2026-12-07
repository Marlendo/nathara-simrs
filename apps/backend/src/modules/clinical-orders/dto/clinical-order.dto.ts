/**
 * @file clinical-order.dto.ts
 * @path apps/backend/src/modules/clinical-orders/dto/clinical-order.dto.ts
 * @description [F3 / AC-1..4] DTO satu pintu order: Lab · Radio · Konsultasi · Tindakan.
 * Field khusus tipe bersifat opsional di DTO (satu body untuk 4 tipe) dan divalidasi
 * di service dengan pesan 400 yang jelas. NOL field klinis/tarif karangan — DITAHAN.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 3
 */

import {
  ClinicalOrderStatus,
  ClinicalOrderType,
  VisitJalur
} from "@prisma/client";
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class CreateClinicalOrderDto {
  /** Tipe order bersama — menentukan field mana yang wajib. */
  @IsEnum(ClinicalOrderType)
  type!: ClinicalOrderType;

  @IsString()
  visitId!: string;

  /** Dokter peminta (FK Visit+Doctor tetap). Untuk MEDICAL_ACTION = pelaksana bila executorId kosong. */
  @IsString()
  doctorId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  // LABORATORY — memakai LaboratoryOrder lama (JANGAN dihapus).
  @IsOptional()
  @IsString()
  @MaxLength(200)
  testType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  panel?: string;

  // RADIOLOGY — memakai RadiologyOrder lama (JANGAN dihapus).
  @IsOptional()
  @IsString()
  @MaxLength(200)
  examType?: string;

  // CONSULTATION — permintaan→jawaban spesialis (2 status).
  @IsOptional()
  @IsString()
  specialistId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  requestNotes?: string;

  // MEDICAL_ACTION — katalog minimal + eksekusi per visit. Tarif DITAHAN.
  @IsOptional()
  @IsString()
  actionId?: string;

  @IsOptional()
  @IsString()
  executorId?: string;
}

export class SetClinicalOrderStatusDto {
  @IsEnum(ClinicalOrderStatus, {
    message: "status harus PENDING, IN_PROGRESS, COMPLETED, atau CANCELLED"
  })
  status!: ClinicalOrderStatus;
}

export class RespondConsultationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  response!: string;

  /** Boleh diisi saat menjawab bila belum tercatat saat permintaan. */
  @IsOptional()
  @IsString()
  specialistId?: string;
}

export class ListClinicalOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  visitId?: string;

  @IsOptional()
  @IsEnum(ClinicalOrderType)
  type?: ClinicalOrderType;

  /** Filter operasional per jalur asal order (Rajal/IGD/Ranap). */
  @IsOptional()
  @IsEnum(VisitJalur)
  jalur?: VisitJalur;
}

export class CreateMedicalActionCatalogDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Tenansi teknis RS — opsional, default RS aktif. */
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

export class SetMedicalActionActiveDto {
  @IsIn([true, false])
  isActive!: boolean;
}

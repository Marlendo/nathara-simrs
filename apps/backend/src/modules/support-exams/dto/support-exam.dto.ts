/**
 * @file support-exam.dto.ts
 * @path apps/backend/src/modules/support-exams/dto/support-exam.dto.ts
 * @description [F7 / M9] DTO penunjang "Lainnya" ekstensibel + kerangka mutu.
 * Kategori = teks bebas (bukan enum): tipe baru = baris katalog baru, tanpa kode baru.
 * NOL tarif/angka klinis karangan — tarif & daftar indikator DITAHAN pemilik dokumen.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import {
  ClinicalOrderStatus,
  LabResultStatus
} from "@prisma/client";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength
} from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class CreateSupportCatalogDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  /** Teks bebas/ekstensibel — lingkup awal DITAHAN pemilik (fisioterapi? gizi? bank darah?). */
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  /** Tenansi teknis RS — opsional, default RS aktif. */
  @IsOptional()
  @IsString()
  hospitalId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SetSupportCatalogActiveDto {
  @IsIn([true, false])
  isActive!: boolean;
}

export class CreateSupportOrderDto {
  @IsString()
  visitId!: string;

  /** Dokter peminta — FK Visit+Doctor tetap mengikuti pola F3. */
  @IsString()
  doctorId!: string;

  /** Baris katalog (kategori ekstensibel) — bukan enum/kode baru di kode. */
  @IsString()
  catalogId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class ListSupportOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  visitId?: string;

  /** Filter kategori bebas (mis. "FISIOTERAPI") — tanpa perubahan kode. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsEnum(LabResultStatus)
  status?: LabResultStatus;
}

export class SetSupportOrderStatusDto {
  @IsEnum(ClinicalOrderStatus, {
    message: "status harus PENDING, IN_PROGRESS, COMPLETED, atau CANCELLED"
  })
  status!: ClinicalOrderStatus;
}

export class InputSupportResultDto {
  /** Hasil teks generik — field klinis final DITAHAN pemilik dokumen. */
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  resultText?: string;

  /** Object key/URL R2 produksi generik (BUKAN PACS). */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  resultFileUrl?: string;
}

export class SetSupportResultStatusDto {
  /** Pola F4: PENDING → VERIFIED → APPROVED; PENDING tidak bisa ditulis lewat sini. */
  @IsIn([LabResultStatus.VERIFIED, LabResultStatus.APPROVED])
  status!: LabResultStatus;
}

export class ListSupportCatalogDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  hospitalId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;
}

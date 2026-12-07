/**
 * @file guarantor.dto.ts
 * @path apps/backend/src/modules/guarantors/dto/guarantor.dto.ts
 * @description [F2 / AC-1] DTO master Penjamin — minimal kode + nama (jenis/kontrak DITAHAN).
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 2
 */

import { PartialType } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class CreateGuarantorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  /** Tenansi RS — opsional, default = RS aktif (teknis, bukan field bisnis penjamin). */
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

export class UpdateGuarantorDto extends PartialType(CreateGuarantorDto) {}

export class ListGuarantorsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  hospitalId?: string;
}

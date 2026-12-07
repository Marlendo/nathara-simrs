/**
 * @file quality.dto.ts
 * @path apps/backend/src/modules/quality-dashboard/dto/quality.dto.ts
 * @description [F7] DTO kerangka dashboard Mutu — definisi indikator, TANPA nilai/angka.
 * Daftar indikator DITAHAN pemilik/komite mutu (§8 celah 15): endpoint hanya
 * mendaftarkan DEFINISI bila pemilik sudah menetapkan, bukan mengarang indikator.
 */

import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateQualityIndicatorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  name!: string;

  /** Kelompok indikator — bebas, tanpa daftar karangan. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  /** Definisi/rumus dari pemilik dokumen; NULL = belum dispesifikasi. */
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  definition?: string;

  /** Sumber definisi (komite mutu/regulasi) — DITAHAN pemilik. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  source?: string;
}

export class SetQualityIndicatorActiveDto {
  @IsIn([true, false])
  isActive!: boolean;
}

export class ListQualityIndicatorsDto {
  /** Filter query string: "true" / "false"; tanpa filter = semua definisi. */
  @IsOptional()
  @IsIn(["true", "false"])
  isActive?: string;
}

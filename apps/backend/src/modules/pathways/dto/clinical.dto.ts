/**
 * @file clinical.dto.ts
 * @path apps/backend/src/modules/pathways/dto/clinical.dto.ts
 * @description [F1] DTO minimum asesmen/triage/admisi. Isi klinis final & skala triage DITAHAN.
 */

import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

export class UpsertAssessmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string;
}

export class UpsertTriageDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string;

  /** Penanda "Tindakan IGD" — rujukan ke Fase 3, bukan entitas tindakan. */
  @IsOptional()
  @IsBoolean()
  actionReferred?: boolean;
}

export class UpdateAdmissionDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  reason?: string;

  /** Penanda "Perawatan" — rujukan ke Fase 3. */
  @IsOptional()
  @IsBoolean()
  careReferred?: boolean;
}

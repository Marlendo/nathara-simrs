/**
 * @file visit-closure.dto.ts
 * @path apps/backend/src/modules/visit-closure/dto/visit-closure.dto.ts
 * @description [F5 / AC-2] DTO penutupan eksplisit: 3 bentuk keluaran + detail opsional.
 * Tidak ada field tarif/denda, tidak ada format surat rujukan, tidak ada status
 * klinis baru — semuanya DITAHAN (roadmap Fase 5 OUT/DITAHAN).
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5
 */

import { VisitClosureType } from "@prisma/client";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class RecordClosureDto {
  @IsIn(
    [VisitClosureType.PULANG, VisitClosureType.DISCHARGE, VisitClosureType.RUJUKAN],
    { message: "type harus PULANG, DISCHARGE, atau RUJUKAN" }
  )
  type!: VisitClosureType;

  /** Tujuan rujukan (teks bebas). Internal/eksternal + format surat = DITAHAN. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  destination?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

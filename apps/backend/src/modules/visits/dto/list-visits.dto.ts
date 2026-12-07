/**
 * @file list-visits.dto.ts
 * @path apps/backend/src/modules/visits/dto/list-visits.dto.ts
 * @description [F1] Filter daftar kunjungan operasional per jalur (AC-5).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { VisitJalur } from "@prisma/client";
import { IsEnum, IsOptional } from "class-validator";


import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class ListVisitsDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(VisitJalur)
  jalur?: VisitJalur;
}

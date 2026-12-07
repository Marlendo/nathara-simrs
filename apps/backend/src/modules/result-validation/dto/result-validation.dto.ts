/**
 * @file result-validation.dto.ts
 * @path apps/backend/src/modules/result-validation/dto/result-validation.dto.ts
 * @description [F4 / AC-1..4] DTO validasi hasil: transisi status + filter worklist/tersedia.
 * Hanya VERIFIED/APPROVED yang boleh menjadi target — PENDING adalah hasil Input.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 4
 */

import { LabResultStatus } from "@prisma/client";
import { IsIn, IsOptional, IsString } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class SetResultStatusDto {
  @IsIn([LabResultStatus.VERIFIED, LabResultStatus.APPROVED], {
    message: "status harus VERIFIED atau APPROVED (rantai PENDING→VERIFIED→APPROVED)"
  })
  status!: LabResultStatus;
}

export class ListResultWorklistDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(["LABORATORY", "RADIOLOGY"])
  kind?: "LABORATORY" | "RADIOLOGY";

  @IsOptional()
  @IsIn([LabResultStatus.PENDING, LabResultStatus.VERIFIED, LabResultStatus.APPROVED])
  status?: LabResultStatus;
}

export class ListAvailableResultsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  visitId?: string;

  @IsOptional()
  @IsIn(["LABORATORY", "RADIOLOGY"])
  kind?: "LABORATORY" | "RADIOLOGY";
}

/**
 * @file list-patients.dto.ts
 * @path apps/backend/src/modules/patients/dto/list-patients.dto.ts
 * @description [Batch 2 / A] Query list pasien: paginasi + cari exact NIK/HP via blind index.
 * @see plan/sa_simrs_0021_batch2.md §API/DB Contract
 */

import { IsOptional, IsString } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class ListPatientsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  nik?: string;

  @IsOptional()
  @IsString()
  phone?: string;
}

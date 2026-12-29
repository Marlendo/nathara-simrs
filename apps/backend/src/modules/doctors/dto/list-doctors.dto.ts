/**
 * @file list-doctors.dto.ts
 * @path apps/backend/src/modules/doctors/dto/list-doctors.dto.ts
 * @description Filter daftar dokter berdasarkan departemen tujuan (D5/L1).
 */

import { IsOptional, IsString } from "class-validator";

import { PaginationQueryDto } from "../../../common/pagination/pagination";

export class ListDoctorsDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  departmentId?: string;
}

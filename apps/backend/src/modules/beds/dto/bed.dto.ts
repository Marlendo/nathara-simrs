/**
 * @file bed.dto.ts
 * @path apps/backend/src/modules/beds/dto/bed.dto.ts
 * @description [F1] DTO Master Bed (kode/nomor unik per Ruang + relasi Ruang wajib).
 */

import { PartialType } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class CreateBedDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @IsString()
  @IsNotEmpty()
  roomId!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBedDto extends PartialType(CreateBedDto) {}

export class ListBedsDto {
  @IsOptional()
  @IsString()
  roomId?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  isActive?: string;
}

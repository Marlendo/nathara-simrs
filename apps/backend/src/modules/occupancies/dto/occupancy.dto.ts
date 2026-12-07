/**
 * @file occupancy.dto.ts
 * @path apps/backend/src/modules/occupancies/dto/occupancy.dto.ts
 * @description [F1 / OPSI B] DTO alur penempatan: masuk / pindah / keluar + filter hunian.
 */

import { IsIn, IsNotEmpty, IsOptional, IsString } from "class-validator";

export class ListOccupanciesDto {
  @IsOptional()
  @IsString()
  roomId?: string;

  @IsOptional()
  @IsString()
  visitId?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  active?: string;
}

export class CheckInDto {
  @IsString()
  @IsNotEmpty()
  visitId!: string;

  @IsString()
  @IsNotEmpty()
  bedId!: string;
}

export class TransferDto {
  @IsString()
  @IsNotEmpty()
  visitId!: string;

  @IsOptional()
  @IsString()
  fromBedId?: string;

  @IsString()
  @IsNotEmpty()
  toBedId!: string;
}

export class CheckOutDto {
  @IsString()
  @IsNotEmpty()
  visitId!: string;
}

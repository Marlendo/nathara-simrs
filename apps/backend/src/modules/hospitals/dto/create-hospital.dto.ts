/**
 * @file create-hospital.dto.ts
 * @path apps/backend/src/modules/hospitals/dto/create-hospital.dto.ts
 * @description DTO validasi POST /v1/hospitals (SA-SIMRS-0021 Batch 2 item B).
 *   `code` dinormalisasi UPPERCASE oleh @Transform sebelum @Matches.
 *   NOL dependency baru (class-transformer/class-validator sudah terpasang).
 */

import { HospitalStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsEmail, IsEnum, IsOptional, IsString, IsUrl, Matches, MinLength } from "class-validator";

function upper(value: unknown): unknown {
  return typeof value === "string" ? value.trim().toUpperCase() : value;
}

export class CreateHospitalDto {
  @Transform(({ value }) => upper(value))
  @Matches(/^[A-Z0-9-]{2,12}$/, { message: "Kode RS: 2-12 huruf kapital, angka, atau tanda hubung" })
  code!: string;

  @IsString()
  @MinLength(3, { message: "Nama RS minimal 3 karakter" })
  name!: string;

  @IsString()
  @MinLength(5, { message: "Alamat minimal 5 karakter" })
  address!: string;

  @IsString()
  @MinLength(8, { message: "Telepon minimal 8 karakter" })
  phone!: string;

  @IsEmail({}, { message: "Email RS tidak valid" })
  email!: string;

  @IsOptional()
  @IsUrl({}, { message: "Logo URL tidak valid" })
  logoUrl?: string;

  @IsOptional()
  @IsEnum(HospitalStatus)
  status?: HospitalStatus;
}

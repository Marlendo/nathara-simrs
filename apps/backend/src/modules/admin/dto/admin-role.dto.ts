/**
 * @file admin-role.dto.ts
 * @path apps/backend/src/modules/admin/dto/admin-role.dto.ts
 * @description [F4] DTO master peran: buat/update + assignment permission (default deny).
 */

import { ArrayNotEmpty, IsArray, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class AdminCreateRoleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  key!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;
}

export class AdminUpdateRoleDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;
}

export class AdminSetRolePermissionsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  permissionKeys!: string[];
}

/**
 * @file create-user.dto.ts
 * @path apps/backend/src/modules/users/dto/create-user.dto.ts
 * @description DTO validasi request users: create-user (class-validator).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { IsArray, IsEmail, IsOptional, IsString } from "class-validator";

export class CreateUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  name!: string;

  // [migrasi SSO] password lokal DIHAPUS — identitas via SSO supabase_sub (server abaikan password).

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleKeys?: string[];

  @IsOptional()
  @IsString()
  hospitalId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;
}


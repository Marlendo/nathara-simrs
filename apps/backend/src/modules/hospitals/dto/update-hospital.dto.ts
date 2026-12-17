/**
 * @file update-hospital.dto.ts
 * @path apps/backend/src/modules/hospitals/dto/update-hospital.dto.ts
 * @description DTO validasi PATCH /v1/hospitals/:id — `code` sengaja DICANTOLKAN
 *   (immutable). Field yang dikirim saja yang diubah.
 */

import { OmitType, PartialType } from "@nestjs/swagger";

import { CreateHospitalDto } from "./create-hospital.dto";

export class UpdateHospitalDto extends PartialType(OmitType(CreateHospitalDto, ["code"] as const)) {}

/**
 * @file update-patient.dto.ts
 * @path apps/backend/src/modules/patients/dto/update-patient.dto.ts
 * @description [Batch 2 / A] Update pasien = partial. NIK/gender tidak wajib, tetapi
 *   bila dikirim tetap divalidasi. `hospitalId` DITOLAK 400 oleh service.
 * @see plan/sa_simrs_0021_batch2.md §1 A.3
 */

import { PartialType } from "@nestjs/swagger";

import { CreatePatientDto } from "./create-patient.dto";

export class UpdatePatientDto extends PartialType(CreatePatientDto) {}

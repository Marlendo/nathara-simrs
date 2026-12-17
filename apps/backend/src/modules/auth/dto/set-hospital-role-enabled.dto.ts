/**
 * @file set-hospital-role-enabled.dto.ts
 * @path apps/backend/src/modules/auth/dto/set-hospital-role-enabled.dto.ts
 * @description [SA-SIMRS-0024] Body toggle ketersediaan peran RS. Tenant TIDAK
 *   pernah diterima dari body — selalu dari sesi internal.
 */

import { IsBoolean } from "class-validator";

export class SetHospitalRoleEnabledDto {
  @IsBoolean()
  enabled!: boolean;
}

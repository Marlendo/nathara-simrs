/**
 * @file tenant.util.ts
 * @path apps/backend/src/common/auth/tenant.util.ts
 * @description Tenant RS dari sesi: principal internal terikat hospitalId,
 *   ADMIN_SSO lintas RS (null = tanpa filter tenant). Pola kanonik
 *   `patients.service.ts:requireTenantHospitalId`.
 */

import { ForbiddenException } from "@nestjs/common";

import type { JwtPayload } from "../../modules/auth/types";

export function isAdminSsoActor(actor?: Pick<JwtPayload, "principalKind"> | null): boolean {
  return actor?.principalKind === "ADMIN_SSO";
}

export function requireTenantHospitalId(actor?: Pick<JwtPayload, "principalKind" | "hospitalId"> | null): string | null {
  if (isAdminSsoActor(actor)) return null;
  if (!actor?.hospitalId) {
    throw new ForbiddenException("Akses ditolak — tenant RS tidak tersedia, silakan login ulang");
  }
  return actor.hospitalId;
}

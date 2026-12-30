/**
 * @file medical-records.controller.ts
 * @path apps/backend/src/modules/medical-records/medical-records.controller.ts
 * @description Controller REST API medical-records: endpoint HTTP. Rekam medis elektronik: SOAP, diagnosis ICD, finalisasi, kerahasiaan.
 * [SA-SIMRS-0037 / sec_simrs_0037] Pintu internal kanonis
 * (DoorResolutionGuard + PermissionsGuard + @InternalAudience("staff")),
 * tenant fail-closed di service, ABAC doctor_patient yang vakum dicabut,
 * addendum dikunci ADMIN_SSO (K2). ADMIN_SSO tetap terlayani lintas RS.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { isAdminSsoActor } from "../../common/auth/tenant.util";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { MedicalRecordsService } from "./medical-records.service";

@ApiTags("medical-records")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
@Controller("medical-records")
export class MedicalRecordsController {
  constructor(private readonly medicalRecords: MedicalRecordsService) {}

  @Get("visit/:visitId")
  @RequirePermissions("medical-records.read")
  getByVisit(@CurrentUser() actor: JwtPayload, @Param("visitId") visitId: string) {
    return this.medicalRecords.getByVisit(visitId, actor);
  }

  /** [F6 / AC-2] Resume per Visit melalui pintu door kanonis (tenant-scoped di service). */
  @Get("visit/:visitId/resume")
  @RequirePermissions("medical-records.read")
  getResumeByVisit(@CurrentUser() actor: JwtPayload, @Param("visitId") visitId: string) {
    return this.medicalRecords.getResumeByVisit(visitId, actor);
  }

  @Get(":id")
  @RequirePermissions("medical-records.read")
  get(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.medicalRecords.get(id, actor);
  }

  @Post("visit/:visitId")
  @RequirePermissions("medical-records.write")
  create(
    @CurrentUser() actor: JwtPayload,
    @Param("visitId") visitId: string,
    @ActorId() actorId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.medicalRecords.create(visitId, actorId, body, actor);
  }

  @Patch(":id")
  @RequirePermissions("medical-records.write")
  update(
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @ActorId() actorId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.medicalRecords.update(id, actorId, body, actor);
  }

  @Post(":id/finalize")
  @RequirePermissions("medical-records.finalize")
  finalize(
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @ActorId() actorId: string,
    @Body() body?: { signatureData?: string }
  ) {
    return this.medicalRecords.finalize(id, actorId, body?.signatureData, actor);
  }

  /**
   * [sec_simrs_0037 K2] Addendum menulis teks klinis plaintext existing:
   * aktor internal ditolak 403 eksplisit, hanya ADMIN_SSO yang diizinkan.
   * Tenant-scope tetap dipasang di service sebagai defense-in-depth.
   */
  @Post(":id/addendum")
  @RequirePermissions("medical-records.write")
  addendum(
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @ActorId() actorId: string,
    @Body() body: { text: string }
  ) {
    if (!isAdminSsoActor(actor)) {
      throw new ForbiddenException("Addendum internal tidak tersedia — gunakan jalur ADMIN_SSO");
    }
    return this.medicalRecords.addendum(id, actorId, body.text, actor);
  }
}

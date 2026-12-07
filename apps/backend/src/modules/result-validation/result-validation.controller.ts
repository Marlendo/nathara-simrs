/**
 * @file result-validation.controller.ts
 * @path apps/backend/src/modules/result-validation/result-validation.controller.ts
 * @description [F4 / AC-1..4] REST validasi hasil Lab + Radio (Input→Validasi→Tersedia).
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA (seperti F3 /v1/orders):
 * role admin + scope SIMRS exact; tanpa hak = 403 dari guard. NOL ubah auth/guard/sesi,
 * NOL permission baru, NOL login lokal, NOL seed demo.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 4
 */

import { Body, Controller, Get, Param, Patch, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import {
  ListAvailableResultsDto,
  ListResultWorklistDto,
  SetResultStatusDto
} from "./dto/result-validation.dto";
import { ResultValidationActor, ResultValidationService } from "./result-validation.service";

@ApiTags("f4-result-validation")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("results")
export class ResultValidationController {
  constructor(private readonly validation: ResultValidationService) {}

  /** Worklist operasional: semua status (termasuk PENDING) untuk dapat diverifikasi. */
  @Get("worklist")
  worklist(@Query() query: ListResultWorklistDto) {
    return this.validation.worklist(query);
  }

  /** [AC-3] Konsumen hilir (RME/kasir/laporan) — hanya hasil APPROVED. */
  @Get("available")
  available(@Query() query: ListAvailableResultsDto) {
    return this.validation.available(query);
  }

  /** [AC-1] Lab: PENDING→VERIFIED→APPROVED + audit LAB_RESULT_VERIFY. */
  @Patch("laboratory/:resultId/status")
  verifyLaboratory(
    @CurrentUser() actor: ResultValidationActor,
    @Param("resultId") resultId: string,
    @Body() dto: SetResultStatusDto
  ) {
    return this.validation.setLaboratoryStatus(actor, resultId, dto);
  }

  /** [AC-2] Radio: transisi identik + audit RADIOLOGY_RESULT_VERIFY. */
  @Patch("radiology/:resultId/status")
  verifyRadiology(
    @CurrentUser() actor: ResultValidationActor,
    @Param("resultId") resultId: string,
    @Body() dto: SetResultStatusDto
  ) {
    return this.validation.setRadiologyStatus(actor, resultId, dto);
  }
}

/**
 * @file pathways.controller.ts
 * @path apps/backend/src/modules/pathways/pathways.controller.ts
 * @description [F1] Endpoint 3 jalur layanan + asesmen/triage/admisi minimum (pintu SSO legacy).
 * - POST /pathways/visits — Visit WAJIB jalur (tanpa jalur → 400 dari DTO).
 * - GET  /pathways/visits?jalur=RAJAL|IGD|RANAP — filter operasional harian (AC-5).
 * - POST /pathways/visits/:id/assessment|triage + PATCH .../admission.
 * Guard: SupabaseSsoGuard kanonis (admin+SIMRS exact). TANPA perubahan auth/guard/sesi.
 * [SA-SIMRS-0033 / F-4] Seluruh 7 handler meneruskan objek `@CurrentUser() actor`
 * penuh (JwtPayload) ke VisitsService; `actor.localUserId` tetap terpisah untuk FK/audit.
 * ADMIN_SSO → tenant null (perilaku lama identik). FE internal DILARANG memakai pintu ini.
 */

import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import type { JwtPayload } from "../auth/types";
import { CreateVisitDto } from "../visits/dto/create-visit.dto";
import { ListVisitsDto } from "../visits/dto/list-visits.dto";
import { UpdateVisitDto } from "../visits/dto/update-visit.dto";
import { VisitsService } from "../visits/visits.service";

import { UpdateAdmissionDto, UpsertAssessmentDto, UpsertTriageDto } from "./dto/clinical.dto";

@ApiTags("f1-pathways")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("pathways")
export class PathwaysController {
  constructor(private readonly visits: VisitsService) {}

  @Post("visits")
  create(@CurrentUser() actor: JwtPayload, @Body() dto: CreateVisitDto) {
    return this.visits.create(actor.localUserId, dto, actor);
  }

  @Get("visits")
  list(@CurrentUser() actor: JwtPayload, @Query() query: ListVisitsDto) {
    return this.visits.list(query, actor);
  }

  @Get("visits/:id")
  get(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.visits.get(id, actor);
  }

  @Put("visits/:id")
  update(@CurrentUser() actor: JwtPayload, @Param("id") id: string, @Body() dto: UpdateVisitDto) {
    return this.visits.update(actor.localUserId, id, dto, actor);
  }

  @Post("visits/:id/assessment")
  assessment(@CurrentUser() actor: JwtPayload, @Param("id") id: string, @Body() dto: UpsertAssessmentDto) {
    return this.visits.upsertAssessment(actor.localUserId, id, dto, actor);
  }

  @Post("visits/:id/triage")
  triage(@CurrentUser() actor: JwtPayload, @Param("id") id: string, @Body() dto: UpsertTriageDto) {
    return this.visits.upsertTriage(actor.localUserId, id, dto, actor);
  }

  @Patch("visits/:id/admission")
  admission(@CurrentUser() actor: JwtPayload, @Param("id") id: string, @Body() dto: UpdateAdmissionDto) {
    return this.visits.updateAdmission(actor.localUserId, id, dto, actor);
  }
}

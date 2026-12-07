/**
 * @file pathways.controller.ts
 * @path apps/backend/src/modules/pathways/pathways.controller.ts
 * @description [F1] Endpoint 3 jalur layanan + asesmen/triage/admisi minimum.
 * - POST /pathways/visits — Visit WAJIB jalur (tanpa jalur → 400 dari DTO).
 * - GET  /pathways/visits?jalur=RAJAL|IGD|RANAP — filter operasional harian (AC-5).
 * - POST /pathways/visits/:id/assessment|triage + PATCH .../admission.
 * Guard: SupabaseSsoGuard kanonis (admin+SIMRS exact). TANPA perubahan auth/guard/sesi.
 */

import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import { F1Actor } from "../rooms/rooms.service";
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
  create(@CurrentUser() actor: F1Actor, @Body() dto: CreateVisitDto) {
    return this.visits.create(actor.localUserId, dto);
  }

  @Get("visits")
  list(@Query() query: ListVisitsDto) {
    return this.visits.list(query);
  }

  @Get("visits/:id")
  get(@Param("id") id: string) {
    return this.visits.get(id);
  }

  @Put("visits/:id")
  update(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpdateVisitDto) {
    return this.visits.update(actor.localUserId, id, dto);
  }

  @Post("visits/:id/assessment")
  assessment(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpsertAssessmentDto) {
    return this.visits.upsertAssessment(actor.localUserId, id, dto);
  }

  @Post("visits/:id/triage")
  triage(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpsertTriageDto) {
    return this.visits.upsertTriage(actor.localUserId, id, dto);
  }

  @Patch("visits/:id/admission")
  admission(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpdateAdmissionDto) {
    return this.visits.updateAdmission(actor.localUserId, id, dto);
  }
}

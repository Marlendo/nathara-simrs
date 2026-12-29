/**
 * @file visits.controller.ts
 * @path apps/backend/src/modules/visits/visits.controller.ts
 * @description Controller REST API visits: endpoint HTTP. Kunjungan klinis: registrasi kunjungan, diagnosis, hubungan ke rekam medis.
 * [SA-SIMRS-0033] Pintu internal (DoorResolutionGuard + PermissionsGuard +
 * @InternalAudience("staff")) untuk seluruh permukaan halaman Kunjungan:
 * detail-record (asesmen/triage/admisi), closure GET/POST, resume GET.
 * ADMIN_SSO tetap dilayani DoorResolutionGuard (tenant null = lintas RS ber-audit).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";
import { UpdateAdmissionDto, UpsertAssessmentDto, UpsertTriageDto } from "../pathways/dto/clinical.dto";
import { RecordClosureDto } from "../visit-closure/dto/visit-closure.dto";

import { CreateVisitDto } from "./dto/create-visit.dto";
import { ListVisitsDto } from "./dto/list-visits.dto";
import { UpdateVisitDto } from "./dto/update-visit.dto";
import { VisitsService } from "./visits.service";

@ApiTags("visits")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
@Controller("visits")
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @RequirePermissions("visits.read")
  @Get()
  async list(@CurrentUser() actor: JwtPayload, @Query() query: ListVisitsDto) {
    const result = await this.visits.list(query, actor);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("visits.read")
  @Get("me")
  async listMine(@ActorId() userId: string, @Query() query: ListVisitsDto) {
    const result = await this.visits.listMine(userId, query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("visits.read")
  @Get(":id/closure")
  getClosure(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.visits.getClosure(id, actor);
  }

  @RequirePermissions("visits.read")
  @Get(":id/resume")
  getResume(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.visits.getResumeByVisit(id, actor);
  }

  @RequirePermissions("visits.write")
  @Post(":id/closure")
  recordClosure(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: RecordClosureDto
  ) {
    return this.visits.recordClosure(actorId, id, dto, actor);
  }

  @RequirePermissions("visits.write")
  @Post(":id/assessment")
  upsertAssessment(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: UpsertAssessmentDto
  ) {
    return this.visits.upsertAssessment(actorId, id, dto, actor);
  }

  @RequirePermissions("visits.write")
  @Post(":id/triage")
  upsertTriage(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: UpsertTriageDto
  ) {
    return this.visits.upsertTriage(actorId, id, dto, actor);
  }

  @RequirePermissions("visits.write")
  @Patch(":id/admission")
  updateAdmission(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: UpdateAdmissionDto
  ) {
    return this.visits.updateAdmission(actorId, id, dto, actor);
  }

  @RequirePermissions("visits.write")
  @Put(":id/end")
  end(
    @ActorId() actorId: string,
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string
  ) {
    return this.visits.end(actorId, id, actor);
  }

  @RequirePermissions("visits.read")
  @Get(":id")
  get(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.visits.get(id, actor);
  }

  @RequirePermissions("visits.write")
  @Post()
  create(@CurrentUser() actor: JwtPayload, @ActorId() actorId: string, @Body() dto: CreateVisitDto) {
    return this.visits.create(actorId, dto, actor);
  }

  @RequirePermissions("visits.write")
  @Put(":id")
  update(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: UpdateVisitDto
  ) {
    return this.visits.update(actorId, id, dto, actor);
  }
}

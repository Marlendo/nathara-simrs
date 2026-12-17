/**
 * @file visits.controller.ts
 * @path apps/backend/src/modules/visits/visits.controller.ts
 * @description Controller REST API visits: endpoint HTTP. Kunjungan klinis: registrasi kunjungan, diagnosis, hubungan ke rekam medis.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";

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
  async list(@Query() query: ListVisitsDto) {
    const result = await this.visits.list(query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("visits.read")
  @Get("me")
  async listMine(@ActorId() userId: string, @Query() query: ListVisitsDto) {
    const result = await this.visits.listMine(userId, query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("visits.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.visits.get(id);
  }

  @RequirePermissions("visits.write")
  @Post()
  create(@ActorId() actorId: string, @Body() dto: CreateVisitDto) {
    return this.visits.create(actorId, dto);
  }

  @RequirePermissions("visits.write")
  @Put(":id")
  update(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: UpdateVisitDto) {
    return this.visits.update(actorId, id, dto);
  }

  @RequirePermissions("visits.write")
  @Put(":id/end")
  end(@ActorId() actorId: string, @Param("id") id: string) {
    return this.visits.end(actorId, id);
  }
}


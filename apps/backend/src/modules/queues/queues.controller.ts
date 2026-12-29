/**
 * @file queues.controller.ts
 * @path apps/backend/src/modules/queues/queues.controller.ts
 * @description Controller REST API queues: endpoint HTTP (tenant-scoped F-02).
 */

import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { CreateQueueEntryDto } from "./dto/create-queue-entry.dto";
import { SetQueueStatusDto } from "./dto/set-queue-status.dto";
import { QueuesService } from "./queues.service";

@ApiTags("queues")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0015: `/queues/dashboard` ikut burst dashboard — skip bucket login.
@SkipThrottle({ login: true })
@Controller("queues")
export class QueuesController {
  constructor(private readonly queues: QueuesService) {}

  @RequirePermissions("queues.read")
  @Get()
  async list(@CurrentUser() actor: JwtPayload, @Query() query: PaginationQueryDto) {
    const result = await this.queues.list(query, actor);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("queues.read")
  @Get("dashboard")
  dashboard(@CurrentUser() actor: JwtPayload, @Query("date") date?: string) {
    return this.queues.dashboard(date, actor);
  }

  @RequirePermissions("queues.read")
  @Get(":id")
  get(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.queues.get(id, actor);
  }

  @RequirePermissions("queues.write")
  @Post()
  create(@ActorId() actorId: string, @CurrentUser() actor: JwtPayload, @Body() dto: CreateQueueEntryDto) {
    return this.queues.create(actorId, dto, actor);
  }

  @RequirePermissions("queues.write")
  @Put(":id/status")
  setStatus(
    @ActorId() actorId: string,
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @Body() body: SetQueueStatusDto
  ) {
    return this.queues.setStatus(actorId, id, body.status, actor);
  }
}

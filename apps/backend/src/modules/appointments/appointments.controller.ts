/**
 * @file appointments.controller.ts
 * @path apps/backend/src/modules/appointments/appointments.controller.ts
 * @description Controller REST API appointments: endpoint HTTP. Janji temu: penjadwalan, status lifecycle, booking pasien mandiri.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";

import { AppointmentsService } from "./appointments.service";
import { CreateAppointmentDto } from "./dto/create-appointment.dto";
import { CreateMyAppointmentDto } from "./dto/create-my-appointment.dto";
import { SetAppointmentStatusDto } from "./dto/set-appointment-status.dto";
import { UpdateAppointmentDto } from "./dto/update-appointment.dto";

@ApiTags("appointments")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0015: data dashboard — bucket `login` (5/mnt) HANYA untuk kredensial SSO.
@SkipThrottle({ login: true })
@Controller("appointments")
export class AppointmentsController {
  constructor(private readonly appts: AppointmentsService) {}

  @RequirePermissions("appointments.read")
  @Get()
  async list(@Query() query: PaginationQueryDto) {
    const result = await this.appts.list(query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("appointments.read")
  @Get("me")
  async listMine(@ActorId() userId: string, @Query() query: PaginationQueryDto) {
    const result = await this.appts.listMine(userId, query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("appointments.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.appts.get(id);
  }

  @RequirePermissions("appointments.write")
  @Post("me")
  createMine(@ActorId() userId: string, @Body() dto: CreateMyAppointmentDto) {
    return this.appts.createMine(userId, dto);
  }

  @RequirePermissions("appointments.write")
  @Post()
  create(
    @ActorId() actorId: string,
    @CurrentUser() user: { roles?: string[] },
    @Body() dto: CreateAppointmentDto
  ) {
    return this.appts.create(actorId, dto, user.roles);
  }

  @RequirePermissions("appointments.write")
  @Put(":id")
  update(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: UpdateAppointmentDto) {
    return this.appts.update(actorId, id, dto);
  }

  @RequirePermissions("appointments.write")
  @Put(":id/status")
  setStatus(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: SetAppointmentStatusDto) {
    return this.appts.setStatus(actorId, id, dto.status);
  }

  @RequirePermissions("appointments.write")
  @Delete(":id")
  remove(@ActorId() actorId: string, @Param("id") id: string) {
    return this.appts.remove(actorId, id);
  }
}


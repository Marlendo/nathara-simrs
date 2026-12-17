/**
 * @file patients.controller.ts
 * @path apps/backend/src/modules/patients/patients.controller.ts
 * @description Controller REST API patients: endpoint HTTP. Manajemen pasien: MRN, data sensitif terenkripsi, blind index, CRUD.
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
import type { JwtPayload } from "../auth/types";

import { CreatePatientDto } from "./dto/create-patient.dto";
import { UpdatePatientDto } from "./dto/update-patient.dto";
import { PatientsService } from "./patients.service";

@ApiTags("patients")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0015: data dashboard — bucket `login` (5/mnt) HANYA untuk kredensial SSO.
@SkipThrottle({ login: true })
@Controller("patients")
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @RequirePermissions("patients.read")
  @Get()
  async list(@CurrentUser() actor: JwtPayload, @Query() query: PaginationQueryDto) {
    const result = await this.patients.list(query, actor);
    return { success: true, data: result.data, meta: result.meta };
  }

  @Get("me")
  async getMine(@ActorId() userId: string) {
    const patient = await this.patients.getMine(userId);
    return { success: true, data: patient };
  }

  @RequirePermissions("patients.read")
  @Get("by-user/:userId")
  getByUser(@CurrentUser() actor: JwtPayload, @Param("userId") userId: string) {
    return this.patients.getByUserId(userId, actor);
  }

  @RequirePermissions("patients.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.patients.get(id);
  }

  @RequirePermissions("patients.write")
  @Post()
  create(@ActorId() actorId: string, @Body() dto: CreatePatientDto) {
    return this.patients.create(actorId, dto);
  }

  @RequirePermissions("patients.write")
  @Put(":id")
  update(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: UpdatePatientDto) {
    return this.patients.update(actorId, id, dto);
  }

  @RequirePermissions("patients.write")
  @Delete(":id")
  remove(@ActorId() actorId: string, @Param("id") id: string) {
    return this.patients.remove(actorId, id);
  }
}


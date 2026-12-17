/**
 * @file patients.controller.ts
 * @path apps/backend/src/modules/patients/patients.controller.ts
 * @description [Batch 2 / A] Controller REST pasien: list masked, detail penuh + audit,
 *   CRUD tenant-scoped. DELETE memakai `patients.delete` (koreksi guard).
 * @see plan/sa_simrs_0021_batch2.md §API/DB Contract
 */

import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { CreatePatientDto } from "./dto/create-patient.dto";
import { ListPatientsDto } from "./dto/list-patients.dto";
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
  async list(@CurrentUser() actor: JwtPayload, @Query() query: ListPatientsDto) {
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
  getByUser(@CurrentUser() actor: JwtPayload, @ActorId() actorId: string, @Param("userId") userId: string) {
    return this.patients.getByUserId(userId, actor, actorId);
  }

  @RequirePermissions("patients.read")
  @Get(":id")
  get(@CurrentUser() actor: JwtPayload, @ActorId() actorId: string, @Param("id") id: string) {
    return this.patients.get(id, actor, actorId);
  }

  @RequirePermissions("patients.write")
  @Post()
  create(@CurrentUser() actor: JwtPayload, @ActorId() actorId: string, @Body() dto: CreatePatientDto) {
    return this.patients.create(actor, actorId, dto);
  }

  @RequirePermissions("patients.write")
  @Put(":id")
  update(
    @CurrentUser() actor: JwtPayload,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: UpdatePatientDto
  ) {
    return this.patients.update(actor, actorId, id, dto);
  }

  // [Batch 2 / A] Koreksi guard: hapus pasien butuh `patients.delete`, bukan `patients.write`.
  @RequirePermissions("patients.delete")
  @Delete(":id")
  remove(@CurrentUser() actor: JwtPayload, @ActorId() actorId: string, @Param("id") id: string) {
    return this.patients.remove(actor, actorId, id);
  }
}

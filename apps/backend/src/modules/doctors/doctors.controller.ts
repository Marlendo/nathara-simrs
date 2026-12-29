/**
 * @file doctors.controller.ts
 * @path apps/backend/src/modules/doctors/doctors.controller.ts
 * @description Controller REST API doctors: endpoint HTTP. Data dokter: spesialisasi, jadwal, lisensi, profil terhubung user.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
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

import { DoctorsService } from "./doctors.service";
import { CreateDoctorDto } from "./dto/create-doctor.dto";
import { ListDoctorsDto } from "./dto/list-doctors.dto";
import { UpdateDoctorDto } from "./dto/update-doctor.dto";

@ApiTags("doctors")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0015: data dashboard — bucket `login` (5/mnt) HANYA untuk kredensial SSO.
@SkipThrottle({ login: true })
@Controller("doctors")
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @RequirePermissions("doctors.read")
  @Get()
  async list(@CurrentUser() actor: JwtPayload, @Query() query: ListDoctorsDto) {
    const result = await this.doctors.list(query, actor);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("doctors.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.doctors.get(id);
  }

  @RequirePermissions("doctors.write")
  @Post()
  create(@ActorId() actorId: string, @Body() dto: CreateDoctorDto) {
    return this.doctors.create(actorId, dto);
  }

  @RequirePermissions("doctors.write")
  @Put(":id")
  update(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: UpdateDoctorDto) {
    return this.doctors.update(actorId, id, dto);
  }

  @RequirePermissions("doctors.write")
  @Delete(":id")
  remove(@ActorId() actorId: string, @Param("id") id: string) {
    return this.doctors.remove(actorId, id);
  }
}


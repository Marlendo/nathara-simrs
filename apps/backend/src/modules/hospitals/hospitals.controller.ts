/**
 * @file hospitals.controller.ts
 * @path apps/backend/src/modules/hospitals/hospitals.controller.ts
 * @description Controller REST API hospitals: endpoint HTTP. Data rumah sakit:
 *   profil institusi + manajemen RS (SA-SIMRS-0021 Batch 2 item B).
 *   Mutasi (POST/PATCH) HANYA pintu SSO + hospitals.write; guard kanonis tidak diubah.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { CreateHospitalDto } from "./dto/create-hospital.dto";
import { UpdateHospitalDto } from "./dto/update-hospital.dto";
import { HospitalsService } from "./hospitals.service";

@ApiTags("hospitals")
@Controller("hospitals")
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0025 defense-in-depth: data RS bukan kredensial.
@SkipThrottle({ login: true })
export class HospitalsController {
  constructor(private readonly hospitals: HospitalsService) {}

  @Get()
  @RequirePermissions("hospitals.read")
  list() {
    return this.hospitals.list();
  }

  @Get("default")
  @RequirePermissions("hospitals.read")
  getDefault() {
    return this.hospitals.getDefault();
  }

  @Get(":id")
  @RequirePermissions("hospitals.read")
  get(@Param("id") id: string) {
    return this.hospitals.get(id);
  }

  /** Create RS — SSO only (method guard), permission hospitals.write. */
  @Post()
  @UseGuards(SupabaseSsoGuard)
  @RequirePermissions("hospitals.write")
  create(@ActorId() actorId: string, @Body() dto: CreateHospitalDto) {
    return this.hospitals.create(actorId, dto);
  }

  /** Edit RS — SSO only (method guard), permission hospitals.write, code immutable. */
  @Patch(":id")
  @UseGuards(SupabaseSsoGuard)
  @RequirePermissions("hospitals.write")
  update(@ActorId() actorId: string, @Param("id") id: string, @Body() dto: UpdateHospitalDto) {
    return this.hospitals.update(actorId, id, dto);
  }
}

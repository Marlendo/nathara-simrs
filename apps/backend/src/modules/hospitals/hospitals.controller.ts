/**
 * @file hospitals.controller.ts
 * @path apps/backend/src/modules/hospitals/hospitals.controller.ts
 * @description Controller REST API hospitals: endpoint HTTP. Data rumah sakit: profil institusi, pengaturan RS.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";

import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";

import { HospitalsService } from "./hospitals.service";

@ApiTags("hospitals")
@Controller("hospitals")
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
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

  @Patch(":id")
  @RequirePermissions("hospitals.write")
  update(
    @Param("id") id: string,
    @Body() body: { name?: string; address?: string; phone?: string; email?: string; logoUrl?: string }
  ) {
    return this.hospitals.update(id, body);
  }
}

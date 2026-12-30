/**
 * @file departments.controller.ts
 * @path apps/backend/src/modules/departments/departments.controller.ts
 * @description Controller REST API departments: endpoint HTTP. Departemen/poli rumah sakit per institusi.
 *   [SA-SIMRS-0035] Tenant sesi fail-closed + endpoint anggota khusus (departments.read/write).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { DepartmentsService } from "./departments.service";

@ApiTags("departments")
@Controller("departments")
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermissions("departments.read")
  list(@CurrentUser() actor: JwtPayload, @Query("hospitalId") hospitalId?: string) {
    return this.departments.list(actor, hospitalId);
  }

  @Get(":id/members/candidates")
  @RequirePermissions("departments.read")
  candidates(
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @Query("type") type: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string
  ) {
    return this.departments.candidates(actor, id, { type, q, page, limit });
  }

  @Get(":id/members")
  @RequirePermissions("departments.read")
  members(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.departments.members(actor, id);
  }

  @Get(":id")
  @RequirePermissions("departments.read")
  get(@CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.departments.get(actor, id);
  }

  @Post()
  @RequirePermissions("departments.write")
  create(
    @CurrentUser() actor: JwtPayload,
    @Body() body: { name: string; code: string; description?: string; hospitalId?: string }
  ) {
    return this.departments.create(actor, body);
  }

  @Patch(":id")
  @RequirePermissions("departments.write")
  update(
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @Body() body: { name?: string; description?: string }
  ) {
    return this.departments.update(actor, id, body);
  }

  @Put(":id/members/:type/:memberId")
  @RequirePermissions("departments.write")
  addMember(
    @ActorId() actorId: string,
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @Param("type") type: string,
    @Param("memberId") memberId: string
  ) {
    return this.departments.addMember(actorId, actor, id, type, memberId);
  }

  @Delete(":id/members/:type/:memberId")
  @RequirePermissions("departments.write")
  removeMember(
    @ActorId() actorId: string,
    @CurrentUser() actor: JwtPayload,
    @Param("id") id: string,
    @Param("type") type: string,
    @Param("memberId") memberId: string
  ) {
    return this.departments.removeMember(actorId, actor, id, type, memberId);
  }
}

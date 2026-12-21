/**
 * @file users.controller.ts
 * @path apps/backend/src/modules/users/users.controller.ts
 * @description Controller REST API users: endpoint HTTP. Manajemen pengguna staff: CRUD user, assignment role & departemen.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import type { JwtPayload } from "../auth/types";

import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UsersService } from "./users.service";

@ApiTags("users")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard, PermissionsGuard)
// SA-SIMRS-0025 defense-in-depth: data pengguna bukan kredensial.
@SkipThrottle({ login: true })
@Controller("users")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermissions("users.read")
  @Get()
  list(@CurrentUser() actor: JwtPayload) {
    return this.users.list(actor);
  }

  @RequirePermissions("users.read")
  @Get("assignable-roles")
  assignableRoles() {
    return this.users.listAssignableRoles();
  }

  @RequirePermissions("users.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.users.get(id);
  }

  @RequirePermissions("users.write")
  @Post()
  create(@ActorId() actorId: string, @CurrentUser() actor: JwtPayload, @Body() dto: CreateUserDto) {
    return this.users.create(actorId, dto, actor);
  }

  @RequirePermissions("users.write")
  @Put(":id")
  update(@ActorId() actorId: string, @CurrentUser() actor: JwtPayload, @Param("id") id: string, @Body() dto: UpdateUserDto) {
    return this.users.update(actorId, id, dto, actor);
  }

  @RequirePermissions("users.write")
  @Delete(":id")
  remove(@ActorId() actorId: string, @CurrentUser() actor: JwtPayload, @Param("id") id: string) {
    return this.users.remove(actorId, id, actor);
  }
}


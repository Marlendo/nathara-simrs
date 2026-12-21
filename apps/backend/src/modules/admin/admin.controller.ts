/**
 * @file admin.controller.ts
 * @path apps/backend/src/modules/admin/admin.controller.ts
 * @description [F4] Endpoint administrasi akun & peran internal — PINTU SSO sahaja.
 *   `@UseGuards(SupabaseSsoGuard, PermissionsGuard)` + permission eksplisit
 *   (`users.write` / `roles.read` / `roles.write`). Principal internal DENY.
 * @see plan/sa_simrs_0020_f1_contract.md §2.2, §6.1
 */

import { Body, Controller, Delete, Get, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request } from "express";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { AdminRolesService } from "./admin-roles.service";
import { AdminUsersService } from "./admin-users.service";
import { AdminInviteUserDto } from "./dto/admin-invite-user.dto";
import { AdminCreateRoleDto, AdminSetRolePermissionsDto, AdminUpdateRoleDto } from "./dto/admin-role.dto";

type AdminRequest = Request & { user?: { localUserId?: string } };

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard, PermissionsGuard)
// SA-SIMRS-0025 defense-in-depth: data administrasi bukan kredensial.
@SkipThrottle({ login: true })
@Controller("admin")
export class AdminController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly roles: AdminRolesService
  ) {}

  private actor(req: AdminRequest, actorId: string) {
    return {
      actorId,
      ip: req.ip,
      userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : undefined
    };
  }

  /** Buat akun internal TANPA password default; token aktivasi tampil sekali. */
  @Post("users/invite")
  @RequirePermissions("users.write")
  invite(@Req() req: AdminRequest, @ActorId() actorId: string, @Body() dto: AdminInviteUserDto) {
    return this.users.invite(dto, this.actor(req, actorId));
  }

  /** Terbitkan token reset sekali pakai + cabut semua sesi user. */
  @Post("users/:id/reset-password")
  @RequirePermissions("users.write")
  resetPassword(@Req() req: AdminRequest, @ActorId() actorId: string, @Param("id") id: string) {
    return this.users.resetPassword(id, this.actor(req, actorId));
  }

  @Get("roles")
  @RequirePermissions("roles.read")
  listRoles() {
    return this.roles.list();
  }

  @Post("roles")
  @RequirePermissions("roles.write")
  createRole(@Req() req: AdminRequest, @ActorId() actorId: string, @Body() dto: AdminCreateRoleDto) {
    return this.roles.create(dto, this.actor(req, actorId));
  }

  @Put("roles/:id")
  @RequirePermissions("roles.write")
  updateRole(
    @Req() req: AdminRequest,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: AdminUpdateRoleDto
  ) {
    return this.roles.update(id, dto, this.actor(req, actorId));
  }

  @Put("roles/:id/permissions")
  @RequirePermissions("roles.write")
  setRolePermissions(
    @Req() req: AdminRequest,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() dto: AdminSetRolePermissionsDto
  ) {
    return this.roles.setPermissions(id, dto, this.actor(req, actorId));
  }

  @Delete("roles/:id")
  @RequirePermissions("roles.write")
  deleteRole(@Req() req: AdminRequest, @ActorId() actorId: string, @Param("id") id: string) {
    return this.roles.remove(id, this.actor(req, actorId));
  }
}

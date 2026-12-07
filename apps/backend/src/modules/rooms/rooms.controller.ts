/**
 * @file rooms.controller.ts
 * @path apps/backend/src/modules/rooms/rooms.controller.ts
 * @description [F1 / AC-R1] Endpoint Master Ruang.
 * Guard: SupabaseSsoGuard kanonis (role admin + scope SIMRS exact) — TANPA perubahan auth/guard/sesi.
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { CreateRoomDto, UpdateRoomDto } from "./dto/room.dto";
import { F1Actor, RoomsService } from "./rooms.service";

@ApiTags("f1-rooms")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("rooms")
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Get()
  list(@Query("hospitalId") hospitalId?: string) {
    return this.rooms.list(hospitalId);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.rooms.get(id);
  }

  @Post()
  create(@CurrentUser() actor: F1Actor, @Body() dto: CreateRoomDto) {
    return this.rooms.create(actor, dto);
  }

  @Patch(":id")
  update(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpdateRoomDto) {
    return this.rooms.update(actor, id, dto);
  }

  @Delete(":id")
  remove(@CurrentUser() actor: F1Actor, @Param("id") id: string) {
    return this.rooms.remove(actor, id);
  }
}

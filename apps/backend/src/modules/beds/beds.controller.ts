/**
 * @file beds.controller.ts
 * @path apps/backend/src/modules/beds/beds.controller.ts
 * @description [F1 / AC-R1/R2] Endpoint Master Bed.
 * Guard: SupabaseSsoGuard kanonis — TANPA perubahan auth/guard/sesi.
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import { F1Actor } from "../rooms/rooms.service";

import { BedsService } from "./beds.service";
import { CreateBedDto, ListBedsDto, UpdateBedDto } from "./dto/bed.dto";

@ApiTags("f1-beds")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("beds")
export class BedsController {
  constructor(private readonly beds: BedsService) {}

  @Get()
  list(@Query() query: ListBedsDto) {
    const isActive = query.isActive === undefined ? undefined : query.isActive === "true";
    return this.beds.list(query.roomId, isActive);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.beds.get(id);
  }

  @Post()
  create(@CurrentUser() actor: F1Actor, @Body() dto: CreateBedDto) {
    return this.beds.create(actor, dto);
  }

  @Patch(":id")
  update(@CurrentUser() actor: F1Actor, @Param("id") id: string, @Body() dto: UpdateBedDto) {
    return this.beds.update(actor, id, dto);
  }

  @Delete(":id")
  remove(@CurrentUser() actor: F1Actor, @Param("id") id: string) {
    return this.beds.remove(actor, id);
  }
}

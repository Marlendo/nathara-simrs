/**
 * @file guarantors.controller.ts
 * @path apps/backend/src/modules/guarantors/guarantors.controller.ts
 * @description [F2 / AC-1] Endpoint CRUD master Penjamin (admin).
 * Guard: SupabaseSsoGuard kanonis (role admin + scope SIMRS exact) — TANPA ubah auth/guard/sesi.
 */

import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { CreateGuarantorDto, ListGuarantorsDto, UpdateGuarantorDto } from "./dto/guarantor.dto";
import { F2Actor, GuarantorsService } from "./guarantors.service";

@ApiTags("f2-guarantors")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("guarantors")
export class GuarantorsController {
  constructor(private readonly guarantors: GuarantorsService) {}

  @Get()
  async list(@Query() query: ListGuarantorsDto) {
    const result = await this.guarantors.list(query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.guarantors.get(id);
  }

  @Post()
  create(@CurrentUser() actor: F2Actor, @Body() dto: CreateGuarantorDto) {
    return this.guarantors.create(actor, dto);
  }

  @Patch(":id")
  update(@CurrentUser() actor: F2Actor, @Param("id") id: string, @Body() dto: UpdateGuarantorDto) {
    return this.guarantors.update(actor, id, dto);
  }

  @Delete(":id")
  remove(@CurrentUser() actor: F2Actor, @Param("id") id: string) {
    return this.guarantors.remove(actor, id);
  }
}

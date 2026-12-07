/**
 * @file clinical-orders.controller.ts
 * @path apps/backend/src/modules/clinical-orders/clinical-orders.controller.ts
 * @description [F3 / AC-1..4] SATU pintu REST untuk Lab + Radio + Konsultasi + Tindakan.
 * Guard: SupabaseSsoGuard kanonis (role admin + scope SIMRS exact) — TANPA ubah auth/guard/sesi.
 * Rute statis dideklarasikan sebelum `:id` agar tidak tertelan parameter.
 */

import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { ClinicalOrdersService, F3Actor } from "./clinical-orders.service";
import {
  CreateClinicalOrderDto,
  CreateMedicalActionCatalogDto,
  ListClinicalOrdersDto,
  RespondConsultationDto,
  SetClinicalOrderStatusDto,
  SetMedicalActionActiveDto
} from "./dto/clinical-order.dto";

@ApiTags("f3-clinical-orders")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("orders")
export class ClinicalOrdersController {
  constructor(private readonly orders: ClinicalOrdersService) {}

  // ── Katalog tindakan medis minimal (tarif DITAHAN) ──
  @Get("medical-actions")
  listMedicalActions(@Query("hospitalId") hospitalId?: string) {
    return this.orders.listMedicalActions(hospitalId);
  }

  @Post("medical-actions")
  createMedicalAction(@CurrentUser() actor: F3Actor, @Body() dto: CreateMedicalActionCatalogDto) {
    return this.orders.createMedicalAction(actor, dto);
  }

  @Patch("medical-actions/:id")
  setMedicalActionActive(
    @CurrentUser() actor: F3Actor,
    @Param("id") id: string,
    @Body() dto: SetMedicalActionActiveDto
  ) {
    return this.orders.setMedicalActionActive(actor, id, dto.isActive);
  }

  // ── Satu mekanisme order bersama ──
  @Get()
  async list(@Query() query: ListClinicalOrdersDto) {
    const result = await this.orders.list(query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @Post()
  create(@CurrentUser() actor: F3Actor, @Body() dto: CreateClinicalOrderDto) {
    return this.orders.create(actor, dto);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.orders.get(id);
  }

  @Patch(":id/status")
  setStatus(@CurrentUser() actor: F3Actor, @Param("id") id: string, @Body() dto: SetClinicalOrderStatusDto) {
    return this.orders.setStatus(actor, id, dto);
  }

  /** Konsultasi request→response (tepat 2 status; spesialis tercatat). */
  @Post(":id/consultation/response")
  respond(
    @CurrentUser() actor: F3Actor,
    @Param("id") id: string,
    @Body() dto: RespondConsultationDto
  ) {
    return this.orders.respondConsultation(actor, id, dto);
  }
}

/**
 * @file quality-dashboard.controller.ts
 * @path apps/backend/src/modules/quality-dashboard/quality-dashboard.controller.ts
 * @description [F7 / AC-2] REST kerangka dashboard Mutu (tahap 13).
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA. NOL login lokal,
 * NOL seed demo, NOL angka indikator karangan, NOL ETL/mart (Fase 8).
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import {
  CreateQualityIndicatorDto,
  ListQualityIndicatorsDto,
  SetQualityIndicatorActiveDto
} from "./dto/quality.dto";
import { F7Actor, QualityDashboardService } from "./quality-dashboard.service";

@ApiTags("f7-quality-dashboard")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
// SA-SIMRS-0015: `/quality/dashboard` — skip bucket login (bukan kredensial).
@SkipThrottle({ login: true })
@Controller("quality")
export class QualityDashboardController {
  constructor(private readonly dashboard: QualityDashboardService) {}

  /** [AC-2] Kerangka + indikator aktif (0 → pesan eksplisit, bukan angka karangan). */
  @Get("dashboard")
  dashboardView() {
    return this.dashboard.dashboard();
  }

  @Get("indicators")
  indicators(@Query() query: ListQualityIndicatorsDto) {
    return this.dashboard.listIndicators(query);
  }

  /** Daftarkan DEFINISI indikator dari pemilik — tanpa angka, default tidak aktif. */
  @Post("indicators")
  register(@CurrentUser() actor: F7Actor, @Body() dto: CreateQualityIndicatorDto) {
    return this.dashboard.registerIndicator(actor, dto);
  }

  @Patch("indicators/:id/active")
  setActive(@CurrentUser() actor: F7Actor, @Param("id") id: string, @Body() dto: SetQualityIndicatorActiveDto) {
    return this.dashboard.setIndicatorActive(actor, id, dto);
  }
}

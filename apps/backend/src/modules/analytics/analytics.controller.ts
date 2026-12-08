/**
 * @file analytics.controller.ts
 * @path apps/backend/src/modules/analytics/analytics.controller.ts
 * @description [F8 / AC-2..4] REST dashboard 4 kelompok, analitik keputusan, status PACS.
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA — NOL perubahan guard/matriks/sesi.
 */

import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { AnalyticsService } from "./analytics.service";

@ApiTags("f8-analytics")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
// SA-SIMRS-0015: `/analytics/dashboard` — skip bucket login (bukan kredensial).
@SkipThrottle({ login: true })
@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** Empat kelompok: Pelayanan • Keuangan • Mutu • Analitik — dari data mart. */
  @Get("dashboard")
  dashboard(@Query("date") date?: string) {
    return this.analytics.dashboard(date);
  }

  /** Monitoring Kinerja • Evaluasi • Strategi Manajemen — indikator final DITAHAN. */
  @Get("decision")
  decision(@Query("date") date?: string) {
    return this.analytics.decision(date);
  }

  /** PACS: ADA/TIDAK-ADA dinyatakan eksplisit (DITAHAN, bukan klaim integrasi). */
  @Get("pacs-status")
  pacsStatus() {
    return this.analytics.pacsStatus();
  }
}

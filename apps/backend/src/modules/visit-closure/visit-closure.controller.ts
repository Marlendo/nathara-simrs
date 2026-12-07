/**
 * @file visit-closure.controller.ts
 * @path apps/backend/src/modules/visit-closure/visit-closure.controller.ts
 * @description [F5 / AC-2..4] REST penutupan kunjungan (Pulang/Discharge/Rujukan).
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA (pola F3 `/orders`, F4 `/results`):
 * role admin + scope SIMRS exact, selain itu 403 dari guard. NOL ubah auth/guard/sesi,
 * NOL permission baru, NOL login lokal, NOL seed demo.
 * `PUT /visits/:id/end` tetap di VisitsController — diselebar ke VisitClosureService.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5
 */

import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { RecordClosureDto } from "./dto/visit-closure.dto";
import { F5Actor, VisitClosureService } from "./visit-closure.service";

@ApiTags("f5-visit-closure")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("visits")
export class VisitClosureController {
  constructor(private readonly closure: VisitClosureService) {}

  /** Kontrak baca penutupan (penanda + rekam + endedAt) untuk detail kunjungan. */
  @Get(":id/closure")
  get(@Param("id") id: string) {
    return this.closure.get(id);
  }

  /** [AC-2] Catat/koreksi Pulang | Discharge | Rujukan sebelum Visit ditutup. */
  @Post(":id/closure")
  record(@CurrentUser() actor: F5Actor, @Param("id") id: string, @Body() dto: RecordClosureDto) {
    return this.closure.record(actor, id, dto);
  }
}
